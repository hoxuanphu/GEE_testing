import io
import unittest
from unittest.mock import Mock, patch

import requests
from fastapi.testclient import TestClient
from PIL import Image

from app import aws_stac, cdse, main, scene_thumbnails


def _mock_response(json_payload=None, image_size=None, status_code=200):
    resp = Mock()
    resp.status_code = status_code
    resp.__enter__ = Mock(return_value=resp)
    resp.__exit__ = Mock(return_value=False)
    if json_payload is not None:
        resp.json.return_value = json_payload
    if image_size is not None:
        raw = io.BytesIO()
        Image.new('RGB', image_size, (12, 34, 56)).save(raw, format='JPEG')
        resp.iter_content.return_value = [raw.getvalue()]
    return resp


class SceneThumbnails(unittest.TestCase):
    def setUp(self):
        cdse.scene_thumbnail.cache_clear()
        cdse._quicklook_bytes.cache_clear()
        self.addCleanup(cdse.scene_thumbnail.cache_clear)
        self.addCleanup(cdse._quicklook_bytes.cache_clear)

    def test_aws_normalization_keeps_only_a_public_preview_path(self):
        trusted = ('https://sentinel-cogs.s3.us-west-2.amazonaws.com/'
                   'sentinel-s2-l2a-cogs/48/P/ZC/2026/11/scene/preview.jpg')
        def feature(href):
            return {'id': 'scene', 'assets': {'thumbnail': {'href': href}}}

        normalize = aws_stac._normalize_features
        self.assertEqual(normalize([feature(trusted)])[0]['thumbnail_url'], trusted)
        self.assertNotIn('thumbnail_url', normalize([feature(trusted + '?signature=x')])[0])
        self.assertNotIn('thumbnail_url', normalize([feature(trusted.replace('amazonaws.com', 'example.com'))])[0])

    def test_cdse_only_reads_quicklook_asset_from_the_selected_product(self):
        product = '0a9798ab-9366-4fa3-80e7-eaae981d7dcf'
        asset = 'b223ef71-0e81-416c-af0c-cdeb23d754e8'
        metadata = _mock_response(json_payload={'Assets': [
            {'Type': 'OTHER', 'Id': product},
            {'Type': 'QUICKLOOK', 'Id': asset, 'DownloadLink': 'https://example.com/wrong'},
        ]})
        image = _mock_response(image_size=(384, 192))
        with patch.object(cdse, '_ensure_env'), patch.object(cdse.requests, 'get', side_effect=[metadata, image]) as get:
            media_type, content = cdse.scene_thumbnail(product)
        self.assertEqual(media_type, 'image/png')
        with Image.open(io.BytesIO(content)) as thumbnail:
            self.assertEqual(thumbnail.size, (192, 96))
        self.assertTrue(get.call_args_list[0].args[0].endswith(f'/Products({product})'))
        self.assertTrue(get.call_args_list[1].args[0].endswith(f'/Assets({asset})/$value'))

    def test_cdse_supports_512_expanded_thumbnail_size(self):
        product = '0a9798ab-9366-4fa3-80e7-eaae981d7dcf'
        asset = 'b223ef71-0e81-416c-af0c-cdeb23d754e8'
        metadata = _mock_response(json_payload={'Assets': [{'Type': 'QUICKLOOK', 'Id': asset}]})
        image = _mock_response(image_size=(1024, 512))
        with patch.object(cdse, '_ensure_env'), patch.object(cdse.requests, 'get', side_effect=[metadata, image]):
            media_type, content = cdse.scene_thumbnail(product, 512)
        self.assertEqual(media_type, 'image/png')
        with Image.open(io.BytesIO(content)) as thumbnail:
            self.assertEqual(thumbnail.size, (512, 256))

    def test_cdse_s1_ocn_and_raw_fall_back_to_sibling_quicklook(self):
        for name, pid in [
            ('S1C_IW_OCN__2SDV_20261222T085004_20261222T085029_010885_015CC4_6E2C.SAFE',
             '11111111-2222-3333-4444-555555555555'),
            ('S1C_IW_RAW__0SDV_20261222T085004_20261222T085029_010885_015CC4_AAAA.SAFE',
             '66666666-7777-8888-9999-aaaaaaaaaaaa'),
        ]:
            with self.subTest(name=name):
                sibling_asset = 'b223ef71-0e81-416c-af0c-cdeb23d754e8'
                product_meta = _mock_response(json_payload={'Name': name, 'Assets': []})
                sibling_search = _mock_response(json_payload={'value': [
                    {'Name': 'S1C_IW_GRDH_1SDV_20261222T085004_20261222T085029_010885_015CC4_9999.SAFE',
                     'Assets': [{'Type': 'QUICKLOOK', 'Id': sibling_asset}]},
                ]})
                image = _mock_response(image_size=(512, 512))
                with patch.object(cdse, '_ensure_env'), patch.object(
                    cdse.requests, 'get', side_effect=[product_meta, sibling_search, image]
                ) as get:
                    media_type, content = cdse.scene_thumbnail(pid)
                self.assertEqual(media_type, 'image/png')
                with Image.open(io.BytesIO(content)) as thumbnail:
                    self.assertEqual(thumbnail.size, (192, 192))
                sibling_filter = get.call_args_list[1].kwargs['params']['$filter']
                self.assertIn("startswith(Name,'S1C_')", sibling_filter)
                self.assertIn("contains(Name,'_010885_015CC4_')", sibling_filter)
                self.assertTrue(get.call_args_list[2].args[0].endswith(f'/Assets({sibling_asset})/$value'))

    def test_cdse_thumbnail_retries_once_after_transient_timeout(self):
        product = '0a9798ab-9366-4fa3-80e7-eaae981d7dcf'
        asset = 'b223ef71-0e81-416c-af0c-cdeb23d754e8'
        metadata = _mock_response(json_payload={'Assets': [{'Type': 'QUICKLOOK', 'Id': asset}]})
        image = _mock_response(image_size=(384, 384))
        with patch.object(cdse, '_ensure_env'), patch.object(cdse.time, 'sleep'), patch.object(
            cdse.requests, 'get', side_effect=[requests.Timeout('slow proxy'), metadata, image]
        ) as get:
            media_type, content = cdse.scene_thumbnail(product)
        self.assertEqual(media_type, 'image/png')
        self.assertEqual(get.call_count, 3)
        with Image.open(io.BytesIO(content)) as thumbnail:
            self.assertEqual(thumbnail.size, (192, 192))

    def test_cdse_expanded_size_reuses_cached_quicklook_and_route_accepts_query_param(self):
        product = '0a9798ab-9366-4fa3-80e7-eaae981d7dcf'
        asset = 'b223ef71-0e81-416c-af0c-cdeb23d754e8'
        metadata = _mock_response(json_payload={'Assets': [{'Type': 'QUICKLOOK', 'Id': asset}]})
        image = _mock_response(image_size=(640, 320))
        client = TestClient(main.app, base_url='http://127.0.0.1:8000', client=('127.0.0.1', 50000))
        with patch.object(cdse, '_ensure_env'), patch.object(
            cdse.requests, 'get', side_effect=[metadata, image]
        ) as get:
            r192 = client.get(f'/api/cdse/thumbnail/{product}')
            r512 = client.get(f'/api/cdse/thumbnail/{product}?size=512')
            r_bad = client.get(f'/api/cdse/thumbnail/{product}?size=999')
        self.assertEqual(r192.status_code, 200)
        self.assertEqual(r512.status_code, 200)
        self.assertEqual(r_bad.status_code, 422)
        # Only 2 CDSE calls total: expanded 512px reused cached raw bytes.
        self.assertEqual(get.call_count, 2)
        with Image.open(io.BytesIO(r192.content)) as small, Image.open(io.BytesIO(r512.content)) as large:
            self.assertEqual(small.size, (192, 96))
            self.assertEqual(large.size, (512, 256))

    def test_quicklook_map_preview_warps_swath_and_provider_route_serves_roi_and_scene(self):
        raw = io.BytesIO()
        Image.new('RGB', (200, 140), (40, 180, 90)).save(raw, format='PNG')
        tilted_s1 = {
            'type': 'Polygon',
            'coordinates': [[[104.96, 0.85], [105.27, 2.36], [103.04, 2.83], [102.73, 1.32], [104.96, 0.85]]],
        }
        sb = scene_thumbnails.scene_bounds(tilted_s1)
        png = scene_thumbnails.render_quicklook_map_preview(raw.getvalue(), tilted_s1, tilted_s1, sb, max_pixels=128)
        with Image.open(io.BytesIO(png)) as img:
            self.assertEqual(img.mode, 'RGBA')
            self.assertLessEqual(max(img.size), 128)
            # Corner outside tilted swath is transparent; center inside swath is opaque green.
            self.assertEqual(img.getpixel((0, 0))[3], 0)
            cx, cy = img.size[0] // 2, img.size[1] // 2
            self.assertGreater(img.getpixel((cx, cy))[3], 200)
            self.assertGreater(img.getpixel((cx, cy))[1], 140)

        pid = '0a9798ab-9366-4fa3-80e7-eaae981d7dcf'
        fake_product = {
            'id': pid, 'name': 'S1D_IW_GRDH_1SDV_TEST.SAFE', 'date': '2026-12-21',
            'size_gb': 1.7, 'online': True, 'cog': False,
            'thumbnail_url': f'/api/cdse/thumbnail/{pid}', 'footprint': tilted_s1,
        }
        client = TestClient(main.app, base_url='http://127.0.0.1:8000', client=('127.0.0.1', 50000))
        with patch.object(main, 'search_s1', return_value=[dict(fake_product)]), \
             patch.object(cdse, '_quicklook_bytes', return_value=raw.getvalue()):
            search = client.get('/api/s1/scenes?lon=104.0&lat=1.8&radius_m=5000&start_date=2026-12-01&end_date=2026-12-22')
            self.assertEqual(search.status_code, 200)
            mp = search.json()['products'][0]['map_preview']
            self.assertTrue(mp['url'].startswith('/api/provider/map-preview/'))
            self.assertTrue(mp['has_roi'])
            r_roi = client.get(mp['url'])
            r_scene = client.get(mp['url'] + '?extent=scene')
        self.assertEqual(r_roi.status_code, 200)
        self.assertEqual(r_scene.status_code, 200)
        self.assertEqual(r_roi.headers['content-type'], 'image/png')
        self.assertEqual(r_scene.headers['content-type'], 'image/png')
