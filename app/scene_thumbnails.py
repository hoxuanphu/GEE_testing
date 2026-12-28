"""Bound concurrent thumbnail work and keep response headers consistent."""
import math

from anyio import CapacityLimiter, to_thread
from fastapi.responses import Response


_workers = CapacityLimiter(4)


def map_bounds(bbox):
    if not isinstance(bbox, dict):
        return None
    west, south, east, north = (bbox.get(key) for key in ('west', 'south', 'east', 'north'))
    if (all(isinstance(value, (int, float)) and math.isfinite(value) for value in (west, south, east, north))
            and -180 <= west < east <= 180 and east - west < 180
            and -85.05112878 <= south < north <= 85.05112878):
        return dict(west=west, south=south, east=east, north=north)
    return None


def scene_bounds(footprint):
    from shapely.geometry import shape
    from shapely.errors import ShapelyError

    if not isinstance(footprint, dict) or footprint.get('type') not in ('Polygon', 'MultiPolygon'):
        return None
    try:
        polygon = shape(footprint)
        if polygon.is_valid and not polygon.is_empty:
            return map_bounds(dict(zip(('west', 'south', 'east', 'north'), polygon.bounds)))
    except (ShapelyError, TypeError, ValueError, IndexError, KeyError):
        return None


def web_mercator_grid(bounds, max_pixels=512):
    from rasterio.transform import from_bounds
    from rasterio.warp import transform_bounds

    extent = transform_bounds('EPSG:4326', 'EPSG:3857',
                              *(bounds[key] for key in ('west', 'south', 'east', 'north')))
    west, south, east, north = extent
    span_x, span_y = east - west, north - south
    scale = max(span_x, span_y) / max_pixels
    width, height = max(1, round(span_x / scale)), max(1, round(span_y / scale))
    return from_bounds(*extent, width, height), width, height


async def load(function, *args):
    return await to_thread.run_sync(function, *args, limiter=_workers)


def response(content, media_type='image/png'):
    return Response(content, media_type=media_type, headers={
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
    })


def _four_corners(footprint):
    if not isinstance(footprint, dict) or footprint.get('type') != 'Polygon':
        return None
    rings = footprint.get('coordinates')
    if not rings or not isinstance(rings[0], list):
        return None
    ring = list(rings[0])
    if len(ring) >= 2 and ring[0] == ring[-1]:
        ring = ring[:-1]
    if len(ring) != 4:
        return None
    pts = []
    for pt in ring:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            return None
        lon, lat = float(pt[0]), float(pt[1])
        if not (math.isfinite(lon) and math.isfinite(lat)):
            return None
        pts.append((lon, lat))
    by_lat = sorted(pts, key=lambda p: p[1], reverse=True)
    nw, ne = sorted(by_lat[:2], key=lambda p: p[0])
    sw, se = sorted(by_lat[2:], key=lambda p: p[0])
    if nw[0] >= ne[0] or sw[0] >= se[0]:
        return None
    return nw, ne, se, sw


def render_quicklook_map_preview(
    raw_bytes: bytes,
    footprint: dict,
    clip_geometry: dict | None,
    bounds: dict,
    *,
    max_pixels: int = 512,
) -> bytes:
    """Warp a provider quicklook JPEG/PNG onto Leaflet's Web Mercator grid."""
    import io
    import numpy as np
    from PIL import Image
    from rasterio.control import GroundControlPoint
    from rasterio.features import geometry_mask
    from rasterio.transform import from_bounds
    from rasterio.warp import Resampling, reproject, transform_geom

    sb = scene_bounds(footprint)
    if sb is None:
        raise ValueError('Scene footprint bounds unavailable')
    dst_transform, dst_w, dst_h = web_mercator_grid(bounds, max_pixels=max_pixels)
    with Image.open(io.BytesIO(raw_bytes), formats=('JPEG', 'PNG')) as image:
        if image.width * image.height > 16_000_000:
            raise ValueError('Quicklook exceeds pixel limit')
        rgba = np.asarray(image.convert('RGBA'), dtype=np.uint8)
    src = np.transpose(rgba, (2, 0, 1))
    _, src_h, src_w = src.shape
    dst = np.zeros((4, dst_h, dst_w), dtype=np.uint8)

    corners = _four_corners(footprint)
    if corners is not None:
        nw, ne, se, sw = corners
        gcps = [
            GroundControlPoint(row=0.0, col=0.0, x=nw[0], y=nw[1]),
            GroundControlPoint(row=0.0, col=float(src_w), x=ne[0], y=ne[1]),
            GroundControlPoint(row=float(src_h), col=float(src_w), x=se[0], y=se[1]),
            GroundControlPoint(row=float(src_h), col=0.0, x=sw[0], y=sw[1]),
        ]
        reproject(
            source=src,
            destination=dst,
            gcps=gcps,
            src_crs='EPSG:4326',
            dst_transform=dst_transform,
            dst_crs='EPSG:3857',
            resampling=Resampling.bilinear,
        )
    else:
        src_transform = from_bounds(sb['west'], sb['south'], sb['east'], sb['north'], src_w, src_h)
        reproject(
            source=src,
            destination=dst,
            src_transform=src_transform,
            src_crs='EPSG:4326',
            dst_transform=dst_transform,
            dst_crs='EPSG:3857',
            resampling=Resampling.bilinear,
        )

    for mask_geom in (footprint, clip_geometry):
        if not isinstance(mask_geom, dict) or not mask_geom.get('type'):
            continue
        geom_3857 = transform_geom('EPSG:4326', 'EPSG:3857', mask_geom)
        inside = geometry_mask(
            [geom_3857],
            out_shape=(dst_h, dst_w),
            transform=dst_transform,
            invert=True,
            all_touched=True,
        )
        dst[3, ~inside] = 0

    out = io.BytesIO()
    Image.fromarray(np.transpose(dst, (1, 2, 0)), mode='RGBA').save(out, format='PNG')
    return out.getvalue()
