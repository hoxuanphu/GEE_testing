import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlsplit

from app import imagery, main
from app.geo import Bbox
from app.timeseries import TimeSeriesStore
from tests.local_client import local_client


class TestS2ProcessingLevel(unittest.TestCase):
    body = dict(dataset='sentinel2', lon=107, lat=10,
                start_date='2026-01-01', end_date='2026-01-02', s2_level='l1c')

    def test_scene_links_and_export_keep_l1c(self):
        bbox = Bbox(107, 10, 107.01, 10.01)
        scene = imagery.SceneInfo('sentinel2', 'COPERNICUS/S2_HARMONIZED',
                                  'exact', '2026-01-01', 0, 'image')
        with tempfile.TemporaryDirectory() as directory, local_client(main.app) as client, \
             mock.patch.object(main, '_ensure_ee'), \
             mock.patch.object(main, '_frozen_download_supported', return_value=False), \
             mock.patch.object(main, '_resolve_selection', return_value=('roi', bbox, None)), \
             mock.patch.object(main, 'best_scene', return_value=scene) as select, \
             mock.patch.object(main, 'preview_rgb', return_value=None), \
             mock.patch.object(main, '_DOWNLOADS_DIR', Path(directory)), \
             mock.patch.object(main, 'download_geotiff', return_value=[]) as export, \
             mock.patch.object(main, 'merge_band_tiffs', side_effect=lambda urls, path, **kw: path.write_bytes(b'tiff')):
            response = client.post('/api/scene', json=self.body)
            self.assertEqual(response.status_code, 200, response.text)
            data = response.json()
            self.assertEqual(parse_qs(urlsplit(data['download_url']).query).get('s2_level'), ['l1c'])
            self.assertIn('B10', data['bands'])
            self.assertNotIn('SCL', data['bands'])
            self.assertEqual(select.call_args.kwargs['s2_level'], 'l1c')
            response = client.get(data['download_url'])
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(export.call_args.kwargs['s2_level'], 'l1c')

    def test_timeseries_search_freezes_l1c_and_toa_band_schema(self):
        with tempfile.TemporaryDirectory() as directory, local_client(main.app) as client, \
             mock.patch.object(main, '_timeseries_store', TimeSeriesStore(Path(directory))), \
             mock.patch.object(main, '_ensure_ee'), \
             mock.patch.object(main, '_resolve_selection', return_value=('roi', Bbox(107, 10, 107.01, 10.01), None)), \
             mock.patch.object(main, 'list_timeseries_scenes', return_value=[]) as search:
            response = client.post('/api/timeseries/search', json=self.body)
            self.assertEqual(response.status_code, 200, response.text)
            parameters = response.json()['parameters']
            self.assertEqual(parameters['s2_level'], 'l1c')
            self.assertEqual(search.call_args.kwargs['s2_level'], 'l1c')
            self.assertIn('B10', parameters['band_metadata'])
            self.assertNotIn('SCL', parameters['bands'])

    def test_l2a_only_auxiliary_bands_rejected_for_l1c(self):
        with local_client(main.app) as client, mock.patch.object(main, '_ensure_ee') as auth, \
             mock.patch.object(main, '_resolve_selection', return_value=('roi', Bbox(107, 10, 107.01, 10.01), None)), \
             mock.patch.object(main, 'best_scene', return_value=None):
            response = client.post('/api/scene', json={**self.body, 's2_auxiliary_bands': ['SCL']})
            self.assertEqual(response.status_code, 422, response.text)
            auth.assert_not_called()
