import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, patch
from threading import Event
import requests

from fastapi import FastAPI
from fastapi.testclient import TestClient
import numpy as np
from PIL import Image
from rasterio.enums import Resampling
from rasterio.io import MemoryFile
from rasterio.transform import from_bounds
from shapely.geometry import MultiPolygon, box, mapping

from app.umbra_api import register_iceye, register_umbra
from app.umbra_catalog import Object, PREFIXES
from app.task_center import DownloadTransferMiddleware, DownloadTransfers
from app.umbra_transfer import _chunks, download, map_preview, thumbnail
from app import umbra_transfer


class RangeTests(unittest.TestCase):
    scene = dict(object_path='open-data/test/scene_GEC.tif', size_bytes=10,
                 etag='"v"', filename='scene_GEC.tif')

    def response(self, start, end, chunks):
        r = MagicMock(status_code=206, headers={
            'Content-Range': f'bytes {start}-{end}/10', 'Content-Length': str(end-start+1),
            'ETag': '"v"'})
        r.__enter__.return_value = r
        r.iter_content.return_value = chunks
        return r

    def test_reconnect_after_partial_read(self):
        def interrupted():
            yield b'01'
            raise requests.ConnectionError()

        replies = [self.response(0, 9, interrupted()), self.response(2, 9, [b'23456789'])]
        with patch.object(umbra_transfer, '_WORKER', SimpleNamespace()), patch.object(
                requests.Session, 'get', side_effect=replies) as get:
            self.assertEqual(umbra_transfer._read_range(self.scene, 0, 10, Event(), None), b'0123456789')
            self.assertEqual(get.call_args.kwargs['headers']['Range'], 'bytes=2-9')
            self.assertEqual(get.call_args.kwargs['headers']['If-Match'], '"v"')

    def test_ranges_and_validator(self):
        app = FastAPI()
        from fastapi import Request

        @app.get('/')
        def route(request: Request):
            return download(self.scene, request.headers)

        with TestClient(app) as client, patch.object(requests.Session, 'get') as get:
            self.assertEqual(client.get('/', headers={'Range':'bytes=10-'}).status_code, 416)
            get.assert_not_called()
            get.return_value = self.response(3, 9, [b'3456789'])
            r = client.get('/', headers={'Range':'bytes=3-', 'If-Range':'"v"'})
            self.assertEqual((r.status_code, r.content, r.headers['Content-Range']),
                             (206, b'3456789', 'bytes 3-9/10'))
            get.return_value = self.response(2, 8, [b'2345678'])
            self.assertEqual(client.get('/', headers={'Range':'bytes=3-'}).status_code, 502)
            get.return_value.headers['ETag'] = '"changed"'
            self.assertEqual(client.get('/', headers={'Range':'bytes=3-'}).status_code, 409)

    def test_full_download_assembles_in_order(self):
        def read(scene, start, end, stop, check):
            return b'0123456789'[start:end]

        app = FastAPI()
        app.get('/')(lambda: download(self.scene))
        with patch.multiple(umbra_transfer, _BLOCK=2, _FIRST=1, _read_range=read), TestClient(app) as client:
            r = client.get('/')
            self.assertEqual((r.status_code, r.content), (200, b'0123456789'))


class UmbraAPITests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        app = FastAPI()
        self.catalog, self.store = register_umbra(app, Path(temp.name), None)
        self.client = TestClient(app)
        self.request = dict(selection_mode='rectangle', center_lon=0, center_lat=0,
                            width_m=2000, height_m=2000, rotation_deg=45,
                            start_date='2026-01-13', end_date='2026-01-13')

    def populate(self, names=('selected', 'second', 'bbox-only'), footprints=None, sicd=False):
        paths = {name: f'{PREFIXES[0]}{name}/scene' for name in names}
        footprints = footprints or {
            'selected': box(-.001, -.001, .001, .001),
            'second': box(-.002, -.002, .002, .002),
            'bbox-only': box(.011, .011, .012, .012),
        }

        def metadata(obj, **_):
            name = obj.path.split('/')[1]
            return {'type': 'Feature', 'id': name, 'geometry': mapping(footprints[name]),
                    'properties': {'datetime': '2026-01-13T23:59:59.999Z' if name == 'selected'
                                   else '2026-01-13T15:00:00Z', 'platform': 'Umbra-07'}}

        suffixes = ['.stac.v2.json', '_GEC.tif']
        if sicd:
            suffixes.append('_SICD.nitf')
        objects = [Object(p + suffix, 4, '"v"') for p in paths.values() for suffix in suffixes]
        with (patch('app.umbra_catalog.list_objects', side_effect=lambda _, p: objects if p == PREFIXES[0] else []),
              patch('app.umbra_catalog.get_sidecar', side_effect=metadata)):
            self.assertTrue(self.catalog.refresh())

    def test_sicd_preview_uses_gec_but_download_stays_nitf(self):
        self.populate(('selected',), sicd=True)
        path = '/api/umbra/search'
        self.assertEqual(self.client.post(path, json=self.request).json()['total'], 1)
        scene, = self.client.post(path, json=dict(self.request, product='SICD')).json()['scenes']
        self.assertEqual(scene['preview_product'], 'GEC')
        self.assertNotIn('browse', scene)
        self.populate(('selected',))
        self.assertEqual(self.client.get(scene['metadata_url']).json()['product'], 'SICD')
        obj = Mock(status_code=200, headers={'Content-Length': '4', 'ETag': '"v"'})
        obj.iter_content.return_value = iter([b'NITF'])
        with patch('app.umbra_transfer.requests.get', return_value=obj) as get:
            response = self.client.get(scene['download_url'])
        self.assertTrue(get.call_args.args[0].endswith('scene_SICD.nitf'))
        self.assertEqual(response.headers['content-type'], 'application/x-nitf')
        self.assertEqual(response.content, b'NITF')
        self.assertEqual(self.client.post(path, json=dict(self.request, product='SLC')).status_code, 422)

    def test_iceye_only_returns_listed_products_with_matching_stac_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            app = FastAPI()
            catalog, _ = register_iceye(app, Path(directory), None)
            client = TestClient(app)
            objects = [Object(f'data/scene_{p}.tif', 4, '"v"') for p in ('GRD', 'SLC', 'CSI', 'QLK')]
            item = Object('stac-items/2025/scene.json', 1000, '"stac"')
            assets = {p.lower() + '-cog': {'href': 'https://iceye-open-data-catalog.s3.amazonaws.com/' + obj.path}
                      for p, obj in zip(('GRD', 'SLC', 'CSI', 'QLK'), objects)}
            doc = dict(type='Feature', id='scene', geometry=mapping(box(-.001, -.001, .001, .001)),
                       properties={'datetime': '2026-01-13T12:00:00Z'}, assets=assets)
            with (patch('app.umbra_catalog.list_objects', side_effect=[objects, [item]]),
                  patch('app.umbra_catalog.get_sidecar', return_value=doc)):
                self.assertTrue(catalog.refresh())
            path = '/api/iceye/search'
            for p in ('GRD', 'SLC', 'CSI'):
                row, = client.post(path, json=dict(self.request, product=p)).json()['scenes']
                self.assertEqual((row['filename'], row['preview_product']), (f'scene_{p}.tif', 'QLK'))
                self.assertEqual(client.get(row['metadata_url']).json()['product'], p)
                self.assertTrue(row['download_url'].startswith(path + '/'))
            self.assertEqual(client.post(path, json=dict(self.request, product='SICD')).status_code, 422)
            with patch('app.umbra_catalog.list_objects', side_effect=[objects[:1], [item]]):
                self.assertTrue(catalog.refresh())
            self.assertEqual(client.post(path, json=dict(self.request, product='CSI')).json()['total'], 0)

    def test_search_without_dates_uses_the_full_catalog(self):
        self.populate()
        request = self.request.copy()
        del request['start_date'], request['end_date']
        response = self.client.post('/api/umbra/search', json=request)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([s['item_id'] for s in response.json()['scenes']], ['selected', 'second'])
        self.assertEqual(self.client.post('/api/umbra/search', json=dict(
            self.request, start_date='2025-01-01', end_date='2025-12-31')).json()['total'], 0)
        self.assertEqual(self.client.post('/api/umbra/search', json=dict(
            request, start_date='2025-01-01')).status_code, 422)

    def test_map_preview_uses_frozen_gec_and_roi(self):
        self.populate()
        data = self.client.post('/api/umbra/search', json=self.request).json()
        row = data['scenes'][1]
        preview = row['map_preview']
        self.assertEqual(preview['bounds'], dict(west=-.002, south=-.002, east=.002, north=.002))
        self.populate(('selected',))
        with patch('app.umbra_transfer.map_preview', create=True, return_value=b'rgba') as render:
            response = self.client.get(preview['url'])
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.content, b'rgba')
        selected, geometry, bounds = render.call_args.args
        self.assertEqual(selected['item_id'], 'second')
        self.assertEqual(geometry, data['parameters']['roi_geometry'])
        self.assertEqual(bounds, preview['bounds'])
        with patch('app.umbra_transfer.map_preview', return_value=b'full') as render:
            self.assertEqual(self.client.get(preview['url'] + '?extent=scene').content, b'full')
            selected, geometry, bounds = render.call_args.args
            self.assertEqual(selected['item_id'], 'second')
            self.assertEqual(bounds, preview['scene_bounds'])
            self.assertEqual(geometry, mapping(box(*row['bbox'])))

    def test_exact_rotated_roi_inclusive_end_and_frozen_download(self):
        self.assertEqual(self.client.post('/api/umbra/search', json=self.request).status_code, 503)
        self.populate()
        result = self.client.post('/api/umbra/search', json=self.request).json()
        self.assertEqual([s['item_id'] for s in result['scenes']], ['selected', 'second'])
        selected, second = result['scenes']
        self.populate(('selected',))
        page = self.client.get(f"/api/umbra/search/{result['search_id']}?offset=1&limit=1").json()
        self.assertEqual(page['scenes'], [second])
        obj = Mock(status_code=200, headers={'Content-Length': '4', 'ETag': '"v"'})
        obj.iter_content.return_value = iter([b'data'])
        with patch('app.umbra_transfer.requests.get', return_value=obj) as get:
            response = self.client.get(second['download_url'])
        self.assertEqual(response.content, b'data')
        self.assertIn('open-data/second/scene_GEC.tif', get.call_args.args[0])
        self.assertEqual(get.call_args.kwargs['headers']['If-Match'], '"v"')
        obj.close.assert_called()
        response = self.client.get(selected['metadata_url'])
        self.assertIn('CC BY 4.0', response.json()['attribution'])
        self.assertIn('selected/scene_GEC.tif', response.json()['download_source'])
        self.assertEqual(self.client.get('/api/umbra/search/missing').status_code, 404)
        self.store.cleanup_expired_jobs(now=10**11)
        self.assertEqual(self.client.get(second['download_url']).status_code, 404)

    def test_changed_version_or_wrong_length_fails_before_streaming(self):
        self.populate(('selected',))
        scene, = self.client.post('/api/umbra/search', json=self.request).json()['scenes']
        for code, headers, expected in [(412, {}, 409), (404, {}, 409),
                (200, {'Content-Length': '4', 'ETag': '"changed"'}, 409),
                (200, {'Content-Length': '3', 'ETag': '"v"'}, 502)]:
            obj = Mock(status_code=code, headers=headers)
            with patch('app.umbra_transfer.requests.get', return_value=obj):
                self.assertEqual(self.client.get(scene['download_url']).status_code, expected)
            obj.close.assert_called_once()

    def test_canonical_link_allocates_a_fresh_attempt_before_streaming(self):
        self.populate(('selected',))
        scene, = self.client.post('/api/umbra/search', json=self.request).json()['scenes']
        link = scene['download_url']
        with patch('app.umbra_transfer.requests.get') as upstream:
            first = self.client.get(link, follow_redirects=False)
            second = self.client.get(link, follow_redirects=False)
            invalid = self.client.get(link + '?attempt=')
        self.assertEqual((first.status_code, second.status_code, invalid.status_code), (307, 307, 422))
        self.assertRegex(first.headers['location'], rf'^{link}\?attempt=[a-f0-9]{{32}}$')
        self.assertNotEqual(first.headers['location'], second.headers['location'])
        self.assertEqual(first.headers['cache-control'], 'no-store')
        upstream.assert_not_called()

    def test_truncated_transfer_raises_instead_of_finishing(self):
        response = Mock()
        response.iter_content.return_value = iter([b'12'])
        with self.assertRaises(OSError):
            list(_chunks(response, 4))

    def test_empty_and_stale_catalog_are_distinct(self):
        self.populate(('selected',))
        result = self.client.post('/api/umbra/search', json=dict(self.request, center_lon=5)).json()
        self.assertEqual(result['total'], 0)
        self.assertEqual(result['parameters']['catalog_state'], 'ready')
        with (patch('app.umbra_catalog.list_objects', side_effect=OSError('network')),
              self.assertLogs('app.umbra_catalog', 'ERROR')):
            self.assertFalse(self.catalog.refresh())
        self.assertEqual(self.client.get('/api/umbra/catalog').json()['state'], 'stale')

    def test_search_keeps_the_state_of_the_generation_it_read(self):
        with patch('app.umbra_catalog.list_objects', return_value=[]):
            self.assertTrue(self.catalog.refresh())
        with (patch('app.umbra_catalog.list_objects', side_effect=OSError('offline fixture')),
              self.assertLogs('app.umbra_catalog', 'ERROR')):
            self.assertFalse(self.catalog.refresh())
        old_generation = self.catalog.status()['generation']
        search = self.catalog.search

        def search_then_publish(*args):
            result = search(*args)
            self.populate(('selected',))
            return result

        with patch.object(self.catalog, 'search', side_effect=search_then_publish):
            old = self.client.post('/api/umbra/search', json=self.request).json()
        latest = self.client.post('/api/umbra/search', json=self.request).json()
        self.assertEqual(old['parameters']['catalog_generation'], old_generation)
        self.assertEqual((old['total'], old['parameters']['catalog_state']), (0, 'stale'))
        self.assertEqual((latest['total'], latest['parameters']['catalog_state']), (1, 'ready'))

    def test_vector_multipolygon_preserves_both_sides_of_the_dateline(self):
        self.populate(footprints={'selected': box(179.3, 10, 179.7, 11),
                                  'second': box(-179.8, 10, -179.5, 11),
                                  'bbox-only': box(-.1, 10, .1, 11)})
        roi = mapping(MultiPolygon([box(179, 9, 180, 12), box(-180, 9, -179, 12)]))
        with patch('app.umbra_api.vector_area', return_value=SimpleNamespace(geometry=roi)):
            response = self.client.post('/api/umbra/search', json={
                'selection_mode': 'vector', 'vector_roi_id': '12345678-1234-1234-1234-123456789abc',
                'start_date': '2026-01-13', 'end_date': '2026-01-13',
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual([scene['item_id'] for scene in response.json()['scenes']], ['selected', 'second'])

    def test_thumbnail_reads_ranges_instead_of_entire_image(self):
        with MemoryFile() as memory:
            with memory.open(driver='GTiff', width=2048, height=2048, count=1, dtype='uint8',
                             crs='EPSG:3857', transform=from_bounds(-1024, -1024, 1024, 1024, 2048, 2048),
                             tiled=True, blockxsize=256, blockysize=256) as dataset:
                dataset.write(np.random.default_rng(3).integers(0, 256, (2048, 2048), dtype=np.uint8), 1)
                dataset.build_overviews([2, 4, 8], Resampling.average)
            payload = memory.read()
        ranges = []

        def get(_, *, headers, **kwargs):
            start, stop = map(int, headers['Range'].removeprefix('bytes=').split('-'))
            body = payload[start:stop + 1]
            ranges.append(len(body))
            response = Mock(status_code=206, headers={'ETag': '"v"',
                'Content-Length': str(len(body)), 'Content-Range': f'bytes {start}-{stop}/{len(payload)}'})
            response.iter_content.return_value = iter([body])
            context = Mock()
            context.__enter__ = Mock(return_value=response)
            context.__exit__ = Mock()
            return context

        with patch('app.umbra_transfer.requests.Session') as session:
            session.return_value.__enter__.return_value.get.side_effect = get
            result = thumbnail('open-data/test/overview_GEC.tif', '"v"', len(payload))
        self.assertEqual(Image.open(BytesIO(result)).size, (512, 512))
        self.assertTrue(0 < sum(ranges) < len(payload) // 2)
        ranges.clear()
        bounds = dict(west=-.003, south=-.003, east=.003, north=.003)
        roi = mapping(MultiPolygon([box(-.002, -.002, -.001, .002),
                                    box(.001, -.002, .002, .002)]))
        scene = {'object_path':'open-data/test/overview_GEC.tif', 'etag':'"v"', 'size_bytes':len(payload)}
        with patch('app.umbra_transfer.requests.Session') as session:
            session.return_value.__enter__.return_value.get.side_effect = get
            image = Image.open(BytesIO(map_preview(scene, roi, bounds)))
        self.assertEqual((image.mode, image.size), ('RGBA', (512, 512)))
        self.assertEqual(image.getpixel((256, 256))[-1], 0)
        self.assertEqual(image.getpixel((128, 256))[-1], 255)
        self.assertEqual(image.getpixel((384, 256))[-1], 255)
        self.assertTrue(0 < sum(ranges) < len(payload) // 2)


class UmbraMiddlewareTests(unittest.IsolatedAsyncioTestCase):
    async def test_cancel_stops_native_transfer_and_closes_s3_response(self):
        obj = Mock(status_code=200, headers={'Content-Length': '4', 'ETag': '"v"'})
        obj.iter_content.return_value = iter([b'12', b'34'])
        scene = {'object_path': 'open-data/test/scene_GEC.tif', 'size_bytes': 4,
                 'etag': '"v"', 'filename': 'scene_GEC.tif'}
        transfers = DownloadTransfers()
        events = []

        async def receive():
            raise AssertionError('Transfer with ASGI 2.4 does not need a receive loop')

        async def send(message):
            events.append(message)
            if message.get('body') == b'12':
                transfers.cancel(transfers.snapshot()[0]['id'])

        async def app(scope, receive, send):
            await download(scene)(scope, receive, send)

        middleware = DownloadTransferMiddleware(app, transfers)
        scope = {'type': 'http', 'method': 'GET', 'asgi': {'spec_version': '2.4'},
                 'path': '/api/umbra/search/snapshot/scenes/0/download',
                 'query_string': b'attempt=' + b'a' * 32}
        with patch('app.umbra_transfer.requests.get', return_value=obj) as upstream:
            await middleware(scope, receive, send)
            self.assertEqual(transfers.snapshot()[0]['status'], 'cancelled')
            self.assertEqual(transfers.snapshot()[0]['bytes_sent'], 2)
            self.assertEqual([m.get('body') for m in events[1:]], [b'12'])
            events.clear()
            await middleware(scope, receive, send)
            self.assertEqual(events[0]['status'], 409)
            upstream.assert_called_once()
            obj.close.assert_called_once()
            obj.iter_content.return_value = iter([b'data'])
            events.clear()
            await middleware(dict(scope, query_string=b'attempt=' + b'b' * 32), receive, send)
            self.assertEqual(events[0]['status'], 200)
            self.assertEqual([item['status'] for item in transfers.snapshot()], ['cancelled', 'completed'])
