"""Sentinel-2 processing levels available from Earth Engine."""
from typing import Literal

S2Level = Literal['l2a', 'l1c']
S2_COLLECTION = 'COPERNICUS/S2_SR_HARMONIZED'
S2_L1C_COLLECTION = 'COPERNICUS/S2_HARMONIZED'


def s2_collection_id(level: S2Level | None = None) -> str:
    return S2_L1C_COLLECTION if level == 'l1c' else S2_COLLECTION


def s2_level_options(level: S2Level | None) -> dict:
    return {'s2_level': level} if level is not None else {}


def is_l1c_asset(asset_id: str) -> bool:
    return asset_id.startswith(S2_L1C_COLLECTION + '/')


def l1c_clear_mask(image):
    # QA60 carries opaque cloud and cirrus bits. Its native mask is kept
    # so callers can distinguish missing QA from measured clear pixels.
    return image.select('QA60').toInt().bitwiseAnd((1 << 10) | (1 << 11)).eq(0)
