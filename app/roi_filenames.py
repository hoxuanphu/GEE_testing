"""Readable ROI filename tags with a digest of the unrounded selection."""
from .download_models import digest
from .geo import RectangleROI


def point_tag(lon: float, lat: float, radius_m: float, rotation_deg: float) -> str:
    lon, lat, radius_m = (float(value) or 0.0 for value in (lon, lat, radius_m))
    angle = float(rotation_deg) % 360
    code = digest((lon, lat, radius_m, angle))[:16]
    return f'pt{lon:.5f}_{lat:.5f}_r{radius_m:g}_a{angle:g}_{code}'


def rectangle_tag(rectangle: RectangleROI) -> str:
    lon = rectangle.center_lon or 0.0
    lat = rectangle.center_lat or 0.0
    width, height, angle = rectangle.width_m, rectangle.height_m, rectangle.rotation_deg
    code = digest((lon, lat, width, height, angle))[:16]
    return f'rect{lon:.5f}_{lat:.5f}_w{width:g}_h{height:g}_a{angle:g}_{code}'
