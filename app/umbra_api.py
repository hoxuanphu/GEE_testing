"""Umbra public catalogue, immutable selection, and asset routes."""
from datetime import date, timedelta
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import ConfigDict, Field, model_validator
from rasterio.errors import RasterioError
import requests
from shapely.errors import ShapelyError
from shapely.geometry import box, mapping

from . import scene_thumbnails, umbra_transfer
from .admin_boundaries import get_province
from .commune_boundaries import get_commune
from .geo import Bbox, MAX_RECTANGLE_DIMENSION_M, point_roi
from .umbra_snapshots import UmbraSnapshotStore
from .umbra_catalog import (ATTRIBUTION, LICENSE_URL, Catalog, CatalogNotReady, IceyeCatalog,
                            Object, get_sidecar, normalize_geometry, object_url)
from .vector_api import vector_area


def _map_bounds(params, scene):
    roi = scene_thumbnails.map_bounds(params.get('bbox'))
    extent = scene.get('bbox')
    if not params.get('roi_geometry') or not roi or not isinstance(extent, (tuple, list)) or len(extent) != 4:
        return None
    west, south, east, north = extent
    return scene_thumbnails.map_bounds(dict(
        west=max(roi['west'], west), south=max(roi['south'], south),
        east=min(roi['east'], east), north=min(roi['north'], north),
    ))


def register_umbra(api, directory, vector_store):
    return register_sar(api, directory, vector_store, Catalog(directory), 'umbra', 'Umbra', ATTRIBUTION)


def register_iceye(api, directory, vector_store):
    return register_sar(api, directory, vector_store, IceyeCatalog(directory), 'iceye', 'ICEYE',
                        'ICEYE · ICEYE SAR Open Data · CC BY 4.0')


def register_sar(api, directory, vector_store, catalog, provider, label, attribution):
    from . import main

    class SearchRequest(main.PointSelectionRequest):
        model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
        product: Literal[catalog.products] = catalog.products[0]
        selection_mode: Literal['point', 'rectangle', 'province', 'commune', 'vector'] = 'point'
        lon: float | None = Field(None, ge=-180, le=180)
        lat: float | None = Field(None, ge=-90, le=90)
        radius_m: float = Field(2000, gt=0, le=main._MAX_RADIUS_M)
        center_lon: float | None = Field(None, ge=-180, le=180)
        center_lat: float | None = Field(None, ge=-90, le=90)
        width_m: float | None = Field(None, gt=0, le=MAX_RECTANGLE_DIMENSION_M)
        height_m: float | None = Field(None, gt=0, le=MAX_RECTANGLE_DIMENSION_M)
        province_id: str | None = Field(None, min_length=1, max_length=20)
        commune_id: str | None = Field(None, min_length=1, max_length=20)
        start_date: str | None = Field(None, pattern=r'^\d{4}-\d{2}-\d{2}$')
        end_date: str | None = Field(None, pattern=r'^\d{4}-\d{2}-\d{2}$')

        @model_validator(mode='after')
        def validate_search(self):
            if (self.start_date is None) != (self.end_date is None):
                raise ValueError('Provide both dates or omit both')
            if self.start_date is not None and (
                date.fromisoformat(self.start_date) > date.fromisoformat(self.end_date)
                or self.end_date == '9999-12-31'
            ):
                raise ValueError('Invalid date interval')
            if (self.selection_mode == 'province') != (self.province_id is not None):
                raise ValueError('Use province_id only with province selection')
            if (self.selection_mode == 'commune') != (self.commune_id is not None):
                raise ValueError('Use commune_id only with commune selection')
            if self.selection_mode == 'point':
                if self.lon is None or self.lat is None:
                    raise ValueError('Point selection requires lon and lat')
            elif self.lon is not None or self.lat is not None or 'radius_m' in self.model_fields_set:
                raise ValueError('Point fields require point selection')
            return self

    store = UmbraSnapshotStore(directory / 'snapshots')
    base = f'/api/{provider}/search'

    def geometry_for(body):
        if body.selection_mode == 'point':
            return point_roi(body.lon, body.lat, body.radius_m, body.rotation_deg)[0]
        if body.selection_mode == 'rectangle':
            return main._rectangle_model(body.center_lon, body.center_lat,
                                         body.width_m, body.height_m, body.rotation_deg).geometry
        if body.selection_mode == 'vector':
            return vector_area(vector_store, body.vector_roi_id).geometry
        area = (get_province(body.province_id) if body.selection_mode == 'province'
                else get_commune(body.commune_id))
        if area is None:
            raise HTTPException(404, 'Không tìm thấy vùng hành chính đã chọn.')
        return area.geometry

    def page(search_id: str, offset: int = 0, limit: int = 50):
        if offset < 0 or not 1 <= limit <= 50:
            raise HTTPException(400, 'offset must be nonnegative and limit must be 1–50')
        result = store.get_search(search_id, offset, limit)
        if result is None:
            raise HTTPException(404, f'Kết quả tìm kiếm {label} đã hết hạn hoặc không tồn tại.')
        for i, scene in enumerate(result['scenes'], offset):
            route = f'{base}/{search_id}/scenes/{i}'
            browse = scene.pop('browse', None)
            scene.setdefault('product', 'GEC')
            scene['preview_product'] = browse['product'] if browse else scene['product']
            if scene['preview_product'] in ('SICD', 'SLC'):
                scene['preview_product'] = None
            if scene['preview_product'] and (bounds := _map_bounds(result['parameters'], scene)):
                scene['map_preview'] = {
                    'url': route + '/map-preview', 'bounds': bounds,
                    'scene_bounds': scene_thumbnails.scene_bounds(mapping(box(*scene['bbox']))),
                }
            for field in ('object_path', 'etag', 'metadata_path', 'metadata_etag',
                          'preview_path', 'preview_etag'):
                scene.pop(field, None)
            scene.update(download_url=route + '/download', metadata_url=route + '/metadata')
            if scene['preview_product']:
                scene['thumbnail_url'] = route + '/thumbnail'
        return result

    def search(body: SearchRequest):
        try:
            roi = normalize_geometry(geometry_for(body))
            geometry = mapping(roi)
            stop = ((date.fromisoformat(body.end_date) + timedelta(days=1)).isoformat()
                    if body.end_date is not None else None)
            version, scenes = catalog.search(geometry, body.start_date, stop, body.product)
            if body.product == 'SICD' and 'product_counts' not in version:
                raise HTTPException(409, 'Hãy cập nhật danh mục Umbra để tìm SICD.')
        except CatalogNotReady:
            raise HTTPException(503, f'Danh mục {label} chưa sẵn sàng. Hãy tạo danh mục trước.') from None
        except (ShapelyError, TypeError, ValueError):
            raise HTTPException(422, f'Vùng tìm ảnh {label} không hợp lệ.') from None
        bbox = Bbox(*roi.bounds)
        parameters = body.model_dump() | {
            'roi_geometry': geometry, 'bbox': vars(bbox), 'catalog_generation': version['generation'],
            'catalog_updated_at': version['updated_at'], 'catalog_skipped': version['skipped'],
            'catalog_state': version['state'],
        }
        return page(store.create_search(parameters, scenes))

    def selected(search_id, index):
        scene = store.get_search_scene(search_id, index)
        if scene is not None:
            return scene
        raise HTTPException(404, f'Không tìm thấy cảnh {label} trong kết quả tìm kiếm.')

    def download(search_id: str, index: int, request: Request):
        try:
            attempt = umbra_transfer.download_attempt(request.scope['query_string'])
        except ValueError:
            raise HTTPException(422, 'Mã lượt tải không hợp lệ.') from None
        scene = selected(search_id, index)
        if attempt is None:
            path = f'{base}/{search_id}/scenes/{index}/download'
            return RedirectResponse(f'{path}?attempt={uuid4().hex}', status_code=307,
                                    headers={'Cache-Control': 'no-store'})
        return umbra_transfer.download(scene, request.headers, request.scope.get('umbra_cancel_check'))

    def metadata(search_id: str, index: int):
        scene = selected(search_id, index)
        path, etag = scene['metadata_path'], scene['metadata_etag']
        original = catalog.metadata(path, etag)
        if original is None:
            try:
                original = get_sidecar(Object(path, 0, etag))
            except (OSError, requests.RequestException, ValueError):
                pass
        document = {name: scene[name] for name in (
            'id', 'item_id', 'collect_id', 'datetime', 'footprint', 'bbox', 'platform',
            'polarizations', 'filename', 'size_bytes', 'etag', 'resolution_azimuth_m',
            'resolution_range_m',
        )}
        document.update(product=scene.get('product', 'GEC'), download_source=object_url(scene['object_path']),
                        metadata_source=object_url(path), original_metadata=original,
                        attribution=attribution, license='CC-BY-4.0', license_url=LICENSE_URL)
        filename = scene['filename'].rsplit('.', 1)[0] + f'_{provider}.json'
        return JSONResponse(document, headers={'Content-Disposition': umbra_transfer.attachment(filename),
                                                'X-Content-Type-Options': 'nosniff'})

    def browse_scene(scene):
        browse = scene.get('browse', scene)
        if browse.get('product') in ('SICD', 'SLC'):
            raise HTTPException(404, 'Cảnh này chưa có ảnh xem trước.')
        return browse

    def thumbnail_bytes(search_id, index):
        scene = selected(search_id, index)
        browse = browse_scene(scene)
        return umbra_transfer.thumbnail(browse['object_path'], browse['etag'], browse['size_bytes'],
                                        scene.get('preview_path'), scene.get('preview_etag'))

    async def thumbnail(search_id: str, index: int):
        try:
            jpeg = await scene_thumbnails.load(thumbnail_bytes, search_id, index)
        except (OSError, ValueError, requests.RequestException):
            raise HTTPException(404, 'Ảnh xem trước không khả dụng.') from None
        return scene_thumbnails.response(jpeg, 'image/jpeg')

    def render_map_preview(search_id, index, extent):
        if index < 0:
            raise HTTPException(404, f'Không tìm thấy cảnh {label}.')
        page = store.get_search(search_id, index, 1)
        if not page or not page['scenes']:
            raise HTTPException(404, f'Không tìm thấy cảnh {label}.')
        scene = page['scenes'][0]
        params = page['parameters']
        bounds = _map_bounds(params, scene)
        if bounds is None:
            raise HTTPException(404, 'Cảnh này chưa có phạm vi xem trước hợp lệ.')
        geometry = params['roi_geometry']
        if extent == 'scene':
            geometry = mapping(box(*scene['bbox']))
            bounds = scene_thumbnails.scene_bounds(geometry)
            if not bounds:
                raise HTTPException(404, 'Scene bounds unavailable')
        return umbra_transfer.map_preview(browse_scene(scene), geometry, bounds)

    async def map_preview(search_id: str, index: int, extent: Literal['roi', 'scene'] = 'roi'):
        try:
            png = await scene_thumbnails.load(render_map_preview, search_id, index, extent)
        except (OSError, ValueError, RasterioError, requests.RequestException):
            raise HTTPException(502, 'Không tải được ảnh trên bản đồ.') from None
        return scene_thumbnails.response(png)

    api.get(f'/api/{provider}/catalog')(catalog.status)
    api.post(f'/api/{provider}/catalog/refresh', status_code=202)(catalog.start)
    api.post(base)(search)
    api.get(base + '/{search_id}')(page)
    api.get(base + '/{search_id}/scenes/{index}/download')(download)
    api.get(base + '/{search_id}/scenes/{index}/metadata')(metadata)
    api.get(base + '/{search_id}/scenes/{index}/thumbnail')(thumbnail)
    api.get(base + '/{search_id}/scenes/{index}/map-preview')(map_preview)
    return catalog, store
