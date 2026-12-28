"""Dataset-specific API platform codes and provider filters (GEE, CDSE, AWS)."""
import ee


_PLATFORMS = {
    's1gee': ('platform_number', {code: code for code in 'ABCD'}),
    'sentinel2': ('SPACECRAFT_NAME', {code: 'Sentinel-2' + code for code in 'ABC'}),
}

_DATASET_PLATFORMS = {
    's1gee': ('Sentinel-1', 'S1', 'ABCD'),
    's1': ('Sentinel-1', 'S1', 'ABCD'),
    's1slc': ('Sentinel-1', 'S1', 'ABCD'),
    's1ocn': ('Sentinel-1', 'S1', 'ABCD'),
    's1raw': ('Sentinel-1', 'S1', 'ABCD'),
    'sentinel2': ('Sentinel-2', 'S2', 'ABC'),
    's2': ('Sentinel-2', 'S2', 'ABC'),
    's2aws': ('Sentinel-2', 'S2', 'ABC'),
    's3': ('Sentinel-3', 'S3', 'AB'),
}


def validate_platform(dataset: str, platform: str | None) -> str | None:
    """Only null means all; never broaden an invalid explicit selection."""
    if platform is None:
        return None
    if dataset not in _DATASET_PLATFORMS:
        raise ValueError(f'Platform filtering is not supported for dataset {dataset}')
    codes = _DATASET_PLATFORMS[dataset][2]
    if not isinstance(platform, str) or len(platform) != 1 or platform not in codes:
        allowed = '/'.join(codes)
        raise ValueError(f'platform must be null or {allowed} for {dataset}')
    return platform


def platform_label(dataset: str, platform: str | None) -> str | None:
    platform = validate_platform(dataset, platform)
    if platform is None:
        return None
    return f'{_DATASET_PLATFORMS[dataset][0]}{platform}'


def cdse_platform_filter(dataset: str, platform: str | None) -> str:
    """Return an OData $filter clause matching the requested Sentinel satellite."""
    platform = validate_platform(dataset, platform)
    if platform is None:
        return ''
    prefix = _DATASET_PLATFORMS[dataset][1]
    return f" and startswith(Name,'{prefix}{platform}_')"


def aws_platform_value(platform: str | None) -> str | None:
    """Return the Earth Search STAC platform identifier for Sentinel-2."""
    platform = validate_platform('s2aws', platform)
    if platform is None:
        return None
    return f'sentinel-2{platform.lower()}'


def apply_platform_filter(collection, dataset: str, platform: str | None):
    platform = validate_platform(dataset, platform)
    if platform is None:
        return collection
    property_name, values = _PLATFORMS[dataset]
    return collection.filter(ee.Filter.eq(property_name, values[platform]))
