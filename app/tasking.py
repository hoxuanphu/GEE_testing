"""Look up planned acquisitions and estimate satellite ground tracks over a ROI."""

from __future__ import annotations

import datetime as dt
from concurrent.futures import ThreadPoolExecutor, wait
from typing import Literal
from xml.etree.ElementTree import ParseError

import numpy as np
from defusedxml.common import DefusedXmlException
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sgp4.api import jday
from sgp4.conveniences import sat_epoch_datetime
from shapely import get_num_coordinates
from shapely.errors import ShapelyError
from shapely.geometry import mapping, shape

from .tasking_pricing import quote_tasking
from .tasking_sources import (
    DYNAMIC_SATELLITE_RE,
    PROVIDERS,
    SATELLITES,
    list_provider_satellites,
    load_orbit,
    load_plan,
    resolve_satellite,
)


router = APIRouter(prefix="/api/tasking", tags=["Tasking"])
MAX_DAYS = 14
MAX_SATELLITES = 25
MAX_RESULTS = 120
SOURCE_WAIT_SECONDS = 40
SOURCE_WORKERS = ThreadPoolExecutor(max_workers=8, thread_name_prefix="tasking-source")


class TaskingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    roi: dict
    start_date: dt.date
    end_date: dt.date
    start_at: dt.datetime | None = None
    end_at: dt.datetime | None = None
    satellites: list[str] = Field(min_length=1, max_length=MAX_SATELLITES)

    @field_validator("satellites")
    @classmethod
    def valid_satellites(cls, values: list[str]) -> list[str]:
        for value in values:
            if value not in SATELLITES and not DYNAMIC_SATELLITE_RE.fullmatch(value):
                raise ValueError(f"Mã vệ tinh không được hỗ trợ: {value}")
        return values


class TaskingPricingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sensor: Literal["optical", "sar"]
    roi: dict | None = None
    area_km2: float | None = Field(default=None, ge=0, le=5_000_000)
    modes: dict[str, str] | None = None
    polarizations: dict[str, str] | None = None
    look_directions: dict[str, str] | None = None


def date_window(
    first: dt.date,
    last: dt.date,
    now: dt.datetime,
    start_at: dt.datetime | None = None,
    end_at: dt.datetime | None = None,
):
    if start_at is not None or end_at is not None:
        if start_at is None or end_at is None:
            raise ValueError("Cần cung cấp cả thời điểm bắt đầu và kết thúc.")
        start_utc = start_at.astimezone(dt.UTC) if start_at.tzinfo else start_at.replace(tzinfo=dt.UTC)
        end_utc = end_at.astimezone(dt.UTC) if end_at.tzinfo else end_at.replace(tzinfo=dt.UTC)
        if end_utc <= start_utc:
            raise ValueError("Thời điểm kết thúc phải sau thời điểm bắt đầu.")
        if end_utc <= now:
            raise ValueError("Khoảng thời gian phải từ hiện tại trở đi.")
        if (end_utc - now) > dt.timedelta(days=MAX_DAYS):
            raise ValueError("Chỉ dự báo tối đa 14 ngày kể từ hiện tại.")
        return max(now, start_utc), end_utc
    if first < now.date() or last < first:
        raise ValueError("Chọn khoảng ngày UTC từ hôm nay trở đi.")
    if (last - now.date()).days >= MAX_DAYS:
        raise ValueError("Chỉ dự báo trong 14 ngày UTC kể từ hôm nay.")
    start = max(now, dt.datetime.combine(first, dt.time(), tzinfo=dt.UTC))
    return start, dt.datetime.combine(last + dt.timedelta(days=1), dt.time(), tzinfo=dt.UTC)


def ground_positions(satellite, start, seconds):
    """Convert SGP4 TEME positions to WGS84 longitude and geodetic latitude."""
    jd, frac = jday(start.year, start.month, start.day, start.hour, start.minute,
                    start.second + start.microsecond / 1e6)
    fractions = np.asarray(seconds, dtype=float) / 86400 + frac
    days = np.floor(fractions)
    errors, positions, _ = satellite.sgp4_array(jd + days, fractions - days)
    since_j2000 = jd - 2451545.0 + fractions
    centuries = since_j2000 / 36525
    # Vallado GMST rotation. Polar motion and UT1 corrections are omitted for this preview.
    sidereal = (67310.54841 + 3164400184.812866 * centuries
                + 0.093104 * centuries**2 - 0.0000062 * centuries**3) / 240
    x, y, z = positions.T
    lon = (np.degrees(np.arctan2(y, x)) - sidereal + 180) % 360 - 180
    horizontal = np.hypot(x, y)
    eccentricity_squared = 6.69437999014e-3
    lat = np.arctan2(z, horizontal * (1 - eccentricity_squared))
    for _ in range(5):
        prime = 6378.137 / np.sqrt(1 - eccentricity_squared * np.sin(lat)**2)
        lat = np.arctan2(z + prime * eccentricity_squared * np.sin(lat), horizontal)
    result = np.column_stack((lon, np.degrees(lat)))
    result[errors != 0] = np.nan
    return result


def track_geometry(positions):
    """Split at ±180° so GeoJSON never draws a line around the wrong world."""
    lines = []
    points = []
    for lon, lat in positions:
        if not np.isfinite([lon, lat]).all():
            if len(points) > 1:
                lines.append(points)
            points = []
            continue
        current = [round(float(lon), 5), round(float(lat), 5)]
        if points and abs(current[0] - points[-1][0]) > 180:
            previous = points[-1]
            edge = 180.0 if previous[0] >= 0 else -180.0
            unwrapped_lon = current[0] + 2 * edge
            ratio = (edge - previous[0]) / (unwrapped_lon - previous[0]) if unwrapped_lon != previous[0] else 0
            crossing_lat = round(previous[1] + ratio * (current[1] - previous[1]), 5)
            points.append([edge, crossing_lat])
            lines.append(points)
            points = [[-edge, crossing_lat]]
        points.append(current)
    if len(points) > 1:
        lines.append(points)
    return {"type": "MultiLineString", "coordinates": lines}


def distance_km(positions, lon, lat):
    delta_lon, delta_lat = np.radians(positions - [lon, lat]).T
    a = np.sin(delta_lat / 2)**2 + np.cos(np.radians(lat)) * np.cos(np.radians(positions[:, 1])) * np.sin(delta_lon / 2)**2
    return 12742.0176 * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def orbit_passes(satellite, center, start, end, limit_km):
    duration = (end - start).total_seconds()
    samples = np.append(np.arange(0, duration, 30), max(0, duration - 0.001))
    distances = distance_km(ground_positions(satellite, start, samples), center.x, center.y)
    distances = np.where(np.isfinite(distances), distances, np.inf)
    nearest = int(distances.argmin())
    if not np.isfinite(distances[nearest]):
        return None, []
    minima = np.flatnonzero((distances < np.r_[np.inf, distances[:-1]])
                            & (distances <= np.r_[distances[1:], np.inf])
                            & (distances <= limit_km + 120))
    refined = {}
    for index in {*minima, nearest}:
        offsets = np.arange(max(0, samples[index] - 30), min(duration, samples[index] + 31))
        fine = distance_km(ground_positions(satellite, start, offsets), center.x, center.y)
        if np.isfinite(fine).any():
            best = int(np.nanargmin(fine))
            refined[index] = (start + dt.timedelta(seconds=float(offsets[best])), round(float(fine[best]), 1))
        else:
            refined[index] = (start + dt.timedelta(seconds=float(samples[index])), round(float(distances[index]), 1))
    nearby = sorted({refined[i] for i in minima if refined[i][1] <= limit_km})
    return refined[nearest], nearby


def track_at(satellite, when):
    if satellite is None:
        return None, None
    points = ground_positions(satellite, when, np.arange(-180, 181, 10))
    track = track_geometry(points)
    if not track["coordinates"]:
        return None, None
    south, north = points[17, 1], points[19, 1]
    direction = ("ascending" if north > south else "descending") if np.isfinite([south, north]).all() else None
    return track, direction


def load_inputs(ids, start, end):
    orbits, plans, warnings = {}, {}, []
    resolved = {key: resolve_satellite(key) for key in ids}
    forecasts = {key: SOURCE_WORKERS.submit(load_orbit, sat) for key, sat in resolved.items()}
    schedules = {key: SOURCE_WORKERS.submit(load_plan, key, sat, start, end)
                 for key, sat in resolved.items() if sat.mission in ("sentinel-1", "sentinel-2")}
    finished, pending = wait([*forecasts.values(), *schedules.values()], timeout=SOURCE_WAIT_SECONDS)
    for future in pending:
        # A running request can still finish within its download deadline and warm the cache.
        future.cancel()
    for key, future in forecasts.items():
        sat = resolved[key]
        try:
            orbits[key] = future.result(timeout=0) if future in finished else None
        except (OSError, ValueError, KeyError, TypeError):
            orbits[key] = None
        if orbits[key] is None:
            warnings.append(f"{sat.name}: không lấy được bộ phần tử quỹ đạo mới từ CelesTrak.")
    for key, future in schedules.items():
        sat = resolved[key]
        if future not in finished:
            warnings.append(f"{sat.name}: lịch Copernicus chưa tải xong trong thời gian chờ.")
            continue
        try:
            plan = future.result()
        except (OSError, ValueError, ParseError, DefusedXmlException, ShapelyError):
            warnings.append(f"{sat.name}: không đọc được lịch thu nhận Copernicus.")
            continue
        if plan is None:
            warnings.append(f"{sat.name}: chưa có lịch Copernicus cho khoảng ngày này.")
        else:
            plans[key] = plan
            if plan.start > start or plan.end < end:
                warnings.append(f"{sat.name}: tệp lịch chỉ phủ một phần khoảng ngày yêu cầu.")
    return orbits, plans, warnings


def search(roi, ids, start, end):
    orbits, plans, warnings = load_inputs(ids, start, end)
    center = roi.representative_point()
    summaries, rows = [], []
    for key in ids:
        satellite = resolve_satellite(key)
        orbit, plan = orbits.get(key), plans.get(key)
        official = []
        if plan:
            official = [entry for entry in plan.acquisitions
                        if (satellite.mission != "sentinel-2" or entry.mode == "NOBS")
                        and entry.end > start and entry.start < end and entry.footprint.intersects(roi)]
            for entry in official:
                rows.append({"satellite_id": key, "kind": "planned", "start": entry.start, "end": entry.end,
                             "mode": entry.mode, "distance_km": None, "footprint": mapping(entry.footprint)})
        nearest, near = orbit_passes(orbit, center, start, end, satellite.proximity_km) if orbit else (None, [])
        for when, distance in near:
            if any(entry.start - dt.timedelta(minutes=6) <= when <= entry.end + dt.timedelta(minutes=6)
                   for entry in official):
                continue
            rows.append({"satellite_id": key, "kind": "predicted", "start": when, "end": None,
                         "mode": None, "distance_km": distance, "footprint": None})

        track, direction = track_at(orbit, nearest[0]) if nearest else (None, None)
        summaries.append({
            "satellite_id": key, "name": satellite.name,
            "epoch": sat_epoch_datetime(orbit) if orbit else None,
            "track": track, "direction": direction,
            "time": nearest[0] if nearest else None, "distance_km": nearest[1] if nearest else None,
            "schedule": {"start": plan.start, "end": plan.end} if plan else None,
        })
    rows.sort(key=lambda row: (row["start"], row["satellite_id"]))
    for index, row in enumerate(rows[:MAX_RESULTS], 1):
        orbit = orbits.get(row["satellite_id"])
        when = row["start"]
        if orbit is not None and row["end"]:
            seconds = np.linspace(0, (row["end"] - when).total_seconds(), 90)
            distances = distance_km(ground_positions(orbit, when, seconds), center.x, center.y)
            if np.isfinite(distances).any():
                when += dt.timedelta(seconds=float(seconds[np.nanargmin(distances)]))
        row["track"], row["direction"] = track_at(orbit, when)
        row["track_time"] = when if row["track"] else None
        row["id"] = index
    return {"satellites": summaries, "opportunities": rows[:MAX_RESULTS],
            "total": len(rows), "warnings": warnings}


@router.get("/satellites")
def satellites_for_provider(provider: str):
    spec = PROVIDERS.get(provider)
    if spec is None:
        raise HTTPException(422, detail=f"Hãng không hợp lệ: {provider}")
    try:
        items = list_provider_satellites(provider)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(502, detail=f"Không tải được danh sách vệ tinh {spec.name} từ CelesTrak.") from exc
    return {
        "provider": spec.id,
        "name": spec.name,
        "sensor": spec.sensor,
        "satellites": items,
    }


def _validate_roi(raw_roi: dict):
    if raw_roi.get("type") not in {"Polygon", "MultiPolygon"}:
        raise ValueError("ROI phải là Polygon hoặc MultiPolygon WGS84.")
    roi = shape(raw_roi)
    if roi.has_z or get_num_coordinates(roi) > 100000 or roi.is_empty or not roi.is_valid:
        raise ValueError("ROI trống, không hợp lệ hoặc vượt 100.000 đỉnh.")
    west, south, east, north = roi.bounds
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise ValueError("Tọa độ ROI nằm ngoài miền kinh độ hoặc vĩ độ.")
    return roi


@router.post("/pricing")
def pricing(body: TaskingPricingRequest):
    try:
        if body.roi is not None:
            _validate_roi(body.roi)
        return quote_tasking(
            body.sensor,
            roi=body.roi,
            area_km2=body.area_km2,
            modes=body.modes,
            polarizations=body.polarizations,
            look_directions=body.look_directions,
        )
    except (ShapelyError, AttributeError, IndexError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(422, detail=str(exc)) from exc


@router.post("/opportunities")
def opportunities(body: TaskingRequest):
    try:
        start, end = date_window(
            body.start_date, body.end_date, dt.datetime.now(dt.UTC),
            start_at=body.start_at, end_at=body.end_at,
        )
        roi = _validate_roi(body.roi)
    except (ShapelyError, AttributeError, IndexError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    return search(roi, list(dict.fromkeys(body.satellites)), start, end)
