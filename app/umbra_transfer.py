"""Stream a frozen public GEC object and read small overview previews."""
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from threading import Event, local
from functools import lru_cache
from inspect import signature
from io import BytesIO, RawIOBase
import json
import os
import re
from time import monotonic
from urllib.parse import parse_qs, quote

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
import numpy as np
from PIL import Image
import rasterio
from rasterio.control import GroundControlPoint
from rasterio.enums import ColorInterp, Resampling
from rasterio.features import geometry_mask
from rasterio.transform import array_bounds
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject, transform_bounds, transform_geom
import requests

from .scene_thumbnails import web_mercator_grid
from .umbra_catalog import object_url, small_get


CHUNK_SIZE = 1024**2
PREVIEW_LIMIT = 8 * 1024**2
PREVIEW_PIXELS = 512
_HAS_OPENER = 'opener' in signature(rasterio.open).parameters


def download_attempt(query):
    values = parse_qs(query.decode('utf-8', errors='replace'), keep_blank_values=True).get('attempt')
    if values is None:
        return None
    if len(values) != 1 or not re.fullmatch(r'[a-f0-9]{32}', values[0]):
        raise ValueError('Invalid Umbra download attempt')
    return values[0]


def attachment(filename):
    filename = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*]', '_', filename).strip(' .')
    return "attachment; filename*=UTF-8''" + quote(filename or 'umbra', safe='')


def _chunks(response, expected):
    sent = 0
    for part in response.iter_content(CHUNK_SIZE):
        if part:
            sent += len(part)
            if sent > expected:
                raise OSError('Umbra response exceeds declared length')
            yield part
    if sent != expected:
        raise OSError('Umbra response ended before the complete file')


def _media_type(scene):
    return 'application/x-nitf' if scene.get('product') == 'SICD' else 'image/tiff'


class _AssetResponse(StreamingResponse):
    def __init__(self, response, scene):
        self.upstream = response
        super().__init__(_chunks(response, scene['size_bytes']), media_type=_media_type(scene), headers={
            'Content-Length': str(scene['size_bytes']),
            'Content-Disposition': attachment(scene['filename']),
            'X-Content-Type-Options': 'nosniff',
        })

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.upstream.close()


_RANGE_POOL = ThreadPoolExecutor(max_workers=12, thread_name_prefix='umbra')
_WORKER = local()
_BLOCK = 512 * 1024
_FIRST = 64 * 1024


def _read_range(scene, start, end, stop, check):
    """Exclusive end. Reconnect at the first missing byte, pinned to the same object."""
    result = bytearray()
    for attempt in range(5):
        if stop.is_set():
            raise OSError('Transfer stopped')
        if check:
            check()
        headers = {'If-Match': scene['etag'], 'Accept-Encoding': 'identity',
                   'Range': f'bytes={start}-{end-1}'}
        if not hasattr(_WORKER, 'session'):
            _WORKER.session = requests.Session()
        try:
            with _WORKER.session.get(object_url(scene['object_path']), stream=True, allow_redirects=False,
                              headers=headers, timeout=(6, 10)) as response:
                h = response.headers
                if response.status_code in (404, 412) or (
                        response.status_code == 206 and h.get('ETag') != scene['etag']):
                    raise HTTPException(409, 'Tệp SAR đã thay đổi. Hãy tìm lại cảnh.')
                if response.status_code in (408, 429, 500, 502, 503, 504):
                    response.raise_for_status()
                if (response.status_code != 206 or h.get('Content-Length') != str(end-start)
                        or h.get('Content-Range') != f"bytes {start}-{end-1}/{scene['size_bytes']}"
                        or h.get('Content-Encoding', 'identity').lower() != 'identity'):
                    raise HTTPException(502, 'Khoảng dữ liệu SAR không hợp lệ.')
                since, initial = monotonic(), start
                for data in response.iter_content(16384):
                    if stop.is_set():
                        raise OSError('Transfer stopped')
                    if check:
                        check()
                    start += len(data)
                    if start > end:
                        raise HTTPException(502, 'S3 trả thừa dữ liệu.')
                    result.extend(data)
                    elapsed = monotonic() - since
                    if attempt < 3 and elapsed >= 4 and start-initial < 65536 * elapsed:
                        break
                if start == end:
                    return bytes(result)
        except requests.RequestException:
            pass
        _WORKER.session.close()
        del _WORKER.session
        if attempt < 4:
            stop.wait(0.2 * 2**attempt)
    raise HTTPException(502, 'Không tải đủ dữ liệu SAR sau 5 lần thử.')


class _ParallelResponse(StreamingResponse):
    def __init__(self, scene, start, end, partial, check):
        self.stop = Event()
        headers = {'Content-Length': str(end-start), 'Accept-Ranges': 'bytes',
                   'ETag': scene['etag'], 'Content-Disposition': attachment(scene['filename']),
                   'X-Content-Type-Options': 'nosniff'}
        if partial:
            headers['Content-Range'] = f"bytes {start}-{end-1}/{scene['size_bytes']}"
        # Validate the version and range support before committing HTTP headers.
        first = _read_range(scene, start, min(start + _FIRST, end), self.stop, check)
        super().__init__(self._parts(scene, first, start+len(first), end, check),
                         status_code=206 if partial else 200, media_type=_media_type(scene), headers=headers)

    def _parts(self, scene, first, pos, end, check):
        yield first
        pending = deque()
        while pos < end or pending:
            while pos < end and len(pending) < 4:
                nxt = min(pos + _BLOCK, end)
                pending.append(_RANGE_POOL.submit(_read_range, scene, pos, nxt, self.stop, check))
                pos = nxt
            yield pending.popleft().result()

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.stop.set()


def download(scene, headers=None, check=None):
    size = scene['size_bytes']
    headers = headers or {}
    value = headers.get('range', '')
    if value and headers.get('if-range', scene['etag']) == scene['etag']:
        match = re.fullmatch(r'bytes=(\d{0,20})-(\d{0,20})', value)
        if match and any(match.groups()):
            left, right = match.groups()
            start = int(left) if left else max(0, size-int(right))
            end = min(size, int(right)+1) if left and right else size
            if start < end:
                return _ParallelResponse(scene, start, end, True, check)
        raise HTTPException(416, headers={'Content-Range': f'bytes */{size}'})
    if size > _FIRST:
        return _ParallelResponse(scene, 0, size, False, check)
    try:
        response = requests.get(object_url(scene['object_path']), stream=True, allow_redirects=False,
                                timeout=(8, 25), headers={
                                    'If-Match': scene['etag'], 'Accept-Encoding': 'identity',
                                })
    except requests.RequestException:
        raise HTTPException(502, 'Không kết nối được bucket S3.') from None
    if response.status_code in (404, 412) or (
        response.status_code == 200 and response.headers.get('ETag') != scene['etag']
    ):
        response.close()
        raise HTTPException(409, 'Tệp SAR đã thay đổi hoặc không còn. Hãy tìm lại cảnh.')
    if (response.status_code != 200 or response.headers.get('Content-Length') != str(scene['size_bytes'])
            or response.headers.get('Content-Encoding', 'identity').lower() != 'identity'):
        response.close()
        raise HTTPException(502, 'S3 trả dữ liệu không khớp với thông tin tệp đã chọn.')
    return _AssetResponse(response, scene)


class _RangeSource:
    """Share one byte budget and block cache between GDAL file handles."""
    block_size = 128 * 1024

    def __init__(self, session, path, etag, size):
        self.session = session
        self.url = object_url(path)
        self.etag, self.size = etag, size
        self.fetched = 0
        self.deadline = monotonic() + 25
        self.blocks = {}

    def open(self, path, mode='rb'):
        if path != 'preview.tif':
            raise FileNotFoundError(path)
        return _RangeFile(self)

    def block(self, start):
        if start not in self.blocks:
            self.blocks[start] = self._fetch(start)
        return self.blocks[start]

    def _fetch(self, start):
        stop = min(start + self.block_size, self.size)
        length = stop - start
        if self.fetched + length > PREVIEW_LIMIT or monotonic() >= self.deadline:
            raise OSError('Umbra preview exceeds transfer budget')
        self.fetched += length
        with self.session.get(self.url, stream=True, allow_redirects=False, timeout=(4, 5), headers={
            'Range': f'bytes={start}-{stop - 1}', 'If-Match': self.etag, 'Accept-Encoding': 'identity',
        }) as response:
            if (response.status_code != 206 or response.headers.get('ETag') != self.etag or
                    response.headers.get('Content-Range') != f'bytes {start}-{stop - 1}/{self.size}' or
                    response.headers.get('Content-Length') != str(length) or
                    response.headers.get('Content-Encoding', 'identity').lower() != 'identity'):
                raise OSError('Umbra did not provide the requested byte range')
            data = bytearray()
            for chunk in response.iter_content(32768):
                data.extend(chunk)
                if len(data) > length or monotonic() >= self.deadline:
                    raise OSError('Umbra preview exceeded response budget')
            if len(data) != length:
                raise OSError('Umbra preview returned an incomplete byte range')
            return bytes(data)


class _RangeFile(RawIOBase):
    def __init__(self, source):
        super().__init__()
        self.source = source
        self.position = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=os.SEEK_SET):
        if whence == os.SEEK_CUR:
            offset += self.position
        elif whence == os.SEEK_END:
            offset += self.source.size
        if offset < 0:
            raise OSError('Invalid seek before start of Umbra preview')
        self.position = offset
        return offset

    def read(self, size=-1):
        end = self.source.size if size < 0 else min(self.position + size, self.source.size)
        if end - self.position > PREVIEW_LIMIT:
            raise OSError('Umbra preview exceeds read budget')
        data = bytearray()
        while self.position < end:
            start = (self.position // self.source.block_size) * self.source.block_size
            block = self.source.block(start)
            take = min(end - self.position, start + len(block) - self.position)
            offset = self.position - start
            data.extend(block[offset:offset + take])
            self.position += take
        return bytes(data)

def _jpeg(image):
    image = image.convert('L')
    image.thumbnail((PREVIEW_PIXELS, PREVIEW_PIXELS))
    output = BytesIO()
    image.save(output, format='JPEG', quality=82)
    return output.getvalue()


@lru_cache(maxsize=128)
def thumbnail(path, etag, size, preview_path=None, preview_etag=None):
    with requests.Session() as session:
        if preview_path:
            try:
                content = small_get(session, object_url(preview_path), headers={'If-Match': preview_etag},
                                    max_bytes=2 * 1024**2)
                with Image.open(BytesIO(content)) as image:
                    if max(image.size) <= 2048:
                        return _jpeg(image)
            except (OSError, ValueError, requests.RequestException, Image.DecompressionBombError):
                pass
        if not _HAS_OPENER:
            raise OSError('Rasterio does not support a bounded remote opener')
        source = _RangeSource(session, path, etag, size)
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'):
            with rasterio.open('preview.tif', opener=source.open, driver='GTiff') as dataset:
                overviews = dataset.overviews(1)
                if not overviews:
                    raise OSError('Umbra GeoTIFF has no overview')
                scale = max(max(dataset.width, dataset.height) / PREVIEW_PIXELS, 1)
                index = min(range(len(overviews)), key=lambda i: abs(overviews[i] - scale))
            with rasterio.open('preview.tif', opener=source.open, driver='GTiff',
                               OVERVIEW_LEVEL=index) as overview:
                scale = max(max(overview.width, overview.height) / PREVIEW_PIXELS, 1)
                pixels = overview.read(1, out_shape=(max(1, round(overview.height / scale)),
                                                     max(1, round(overview.width / scale))), masked=True)
    values = np.asarray(pixels.data, dtype=np.float32)
    valid = ~np.ma.getmaskarray(pixels) & np.isfinite(values)
    if not valid.any():
        raise OSError('Umbra overview has no valid pixels')
    low, high = np.percentile(values[valid], (2, 98))
    output = np.zeros(values.shape, dtype=np.uint8)
    if high > low:
        output[valid] = np.clip((values[valid] - low) * 255 / (high - low), 0, 255).astype(np.uint8)
    return _jpeg(Image.fromarray(output))


def map_preview(scene, geometry, bounds):
    return _georeferenced_preview(scene['object_path'], scene['etag'], scene['size_bytes'],
                                  json.dumps(geometry, separators=(',', ':')), tuple(bounds.items()))


def _gcp_preview(dataset, transform, width, height, target):
    # ICEYE Quicklooks store control points on the original pixel grid.
    points, crs = dataset.gcps
    if not crs or len(points) < 3 or not dataset.overviews(1):
        raise ValueError('Missing georeferenced SAR overview')
    scale = min(1, 2 * PREVIEW_PIXELS / max(dataset.width, dataset.height))
    rows, cols = max(1, round(dataset.height * scale)), max(1, round(dataset.width * scale))
    pixels = dataset.read(1, out_shape=(rows, cols), masked=True).astype(np.float32)
    gcps = [GroundControlPoint(row=p.row * rows / dataset.height, col=p.col * cols / dataset.width,
                               x=p.x, y=p.y, z=p.z) for p in points]
    values = np.empty((height, width), dtype=np.float32)
    reproject(pixels.filled(np.nan), values, gcps=gcps, src_crs=crs, src_nodata=np.nan,
              dst_crs=target, dst_transform=transform, dst_nodata=np.nan)
    return values, np.isfinite(values)


@lru_cache(maxsize=32)
def _georeferenced_preview(path, etag, size, geometry_json, bounds):
    if not _HAS_OPENER:
        raise OSError('Rasterio does not support a bounded remote opener')
    transform, width, height = web_mercator_grid(dict(bounds), PREVIEW_PIXELS)
    target = 'EPSG:3857'
    extent = array_bounds(height, width, transform)
    with requests.Session() as session, rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'):
        source = _RangeSource(session, path, etag, size)
        options = dict(opener=source.open, driver='GTiff')
        with rasterio.open('preview.tif', **options) as dataset:
            use_gcps = not dataset.crs
            if use_gcps:
                values, alpha = _gcp_preview(dataset, transform, width, height, target)
            else:
                west, south, east, north = transform_bounds(target, dataset.crs, *extent)
                inverse = ~dataset.transform
                cells = [inverse * (x, y) for x in (west, east) for y in (south, north)]
                columns, rows = zip(*cells)
                scale = max((max(columns) - min(columns)) / width, (max(rows) - min(rows)) / height)
                for index, factor in enumerate(dataset.overviews(1)):
                    if factor <= scale:
                        options['OVERVIEW_LEVEL'] = index
        if not use_gcps:
            with rasterio.open('preview.tif', **options) as dataset:
                add_alpha = ColorInterp.alpha not in dataset.colorinterp
                with WarpedVRT(dataset, crs=target, transform=transform, width=width, height=height,
                               add_alpha=add_alpha, resampling=Resampling.nearest, warp_mem_limit=32) as view:
                    values = view.read(1).astype(np.float32)
                    alpha = view.read(view.colorinterp.index(ColorInterp.alpha) + 1)
    roi = transform_geom('EPSG:4326', target, json.loads(geometry_json))
    valid = (alpha > 0) & np.isfinite(values) & geometry_mask(
        [roi], out_shape=(height, width), transform=transform, invert=True)
    if not valid.any():
        raise ValueError('Umbra map preview has no valid pixels')
    low, high = np.percentile(values[valid], (2, 98))
    gray = np.zeros(values.shape, dtype=np.uint8)
    gray[valid] = np.clip((values[valid] - low) * 255 / (high - low), 0, 255) if high > low else 128
    rgba = np.stack((gray, gray, gray, valid.astype(np.uint8) * 255), axis=-1)
    output = BytesIO()
    Image.fromarray(rgba).save(output, format='PNG')
    return output.getvalue()
