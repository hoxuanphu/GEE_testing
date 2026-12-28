import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from app.timeseries import TTL_SECONDS, TimeSeriesStore
from app.umbra_snapshots import UmbraSnapshotStore


class UmbraSnapshotsTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.store = UmbraSnapshotStore(self.root)

    def test_searches_share_scene_rows_and_keep_absolute_indices(self):
        scenes = [{'id': f'scene-{index}', 'etag': '"v1"', 'footprint': [[float(index)]]}
                  for index in range(3000)]
        ids = {self.store.create_search({'catalog_generation': 'gen1'}, scenes) for _ in range(4)}
        self.assertEqual(len(ids), 4)
        key = next(iter(ids))
        page = self.store.get_search(key, 50, 2)
        self.assertEqual((page['total'], page['offset'], page['limit']), (3000, 50, 2))
        self.assertEqual([scene['id'] for scene in page['scenes']], ['scene-50', 'scene-51'])
        self.assertEqual(self.store.get_search_scene(key, 50)['etag'], '"v1"')
        self.assertIsNone(self.store.get_search_scene(key, 3000))
        with closing(sqlite3.connect(self.store.db_path)) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM scene_versions').fetchone()[0], 3000)

    def test_legacy_and_current_snapshots_survive_restart_and_expire_independently(self):
        scene = {'id': 'scene', 'etag': '"v1"'}
        legacy = TimeSeriesStore(self.root).create_search({'catalog_generation': 'old'}, [scene])
        with patch('app.umbra_snapshots.time.time', return_value=100):
            old = self.store.create_search({'catalog_generation': 'gen1'}, [scene])
        with patch('app.umbra_snapshots.time.time', return_value=200):
            fresh = self.store.create_search({'catalog_generation': 'gen1'}, [scene])
        reopened = UmbraSnapshotStore(self.root)
        reopened.cleanup_expired_jobs(now=150 + TTL_SECONDS)
        self.assertIsNone(reopened.get_search(old))
        self.assertEqual(reopened.get_search_scene(fresh, 0), scene)
        self.assertEqual(reopened.get_search_scene(legacy['search_id'], 0), scene)
