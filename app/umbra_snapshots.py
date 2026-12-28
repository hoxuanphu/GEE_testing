"""Immutable Umbra search pages with one scene payload per catalogue generation."""
from contextlib import closing, contextmanager
import json
from pathlib import Path
import sqlite3
import time
from uuid import uuid4

from .timeseries import TTL_SECONDS, TimeSeriesStore, _safe, _timestamp


class UmbraSnapshotStore:
    def __init__(self, root: Path):
        self.legacy = TimeSeriesStore(root)
        self.db_path = self.legacy.root / 'umbra-searches.sqlite3'
        with self._connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS snapshots (
                    id TEXT PRIMARY KEY, parameters TEXT NOT NULL, total INTEGER NOT NULL,
                    activity REAL NOT NULL
                );
                CREATE INDEX IF NOT EXISTS snapshots_by_activity ON snapshots(activity);
                CREATE TABLE IF NOT EXISTS scene_versions (
                    generation TEXT NOT NULL, scene_id TEXT NOT NULL, payload TEXT NOT NULL,
                    PRIMARY KEY(generation, scene_id)
                ) WITHOUT ROWID;
                CREATE TABLE IF NOT EXISTS snapshot_scenes (
                    snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
                    ordinal INTEGER NOT NULL, generation TEXT NOT NULL, scene_id TEXT NOT NULL,
                    PRIMARY KEY(snapshot_id, ordinal),
                    FOREIGN KEY(generation, scene_id) REFERENCES scene_versions(generation, scene_id)
                ) WITHOUT ROWID;
                CREATE INDEX IF NOT EXISTS scene_refs ON snapshot_scenes(generation, scene_id);
            """)

    @contextmanager
    def _connect(self):
        with closing(sqlite3.connect(self.db_path, timeout=30)) as db, db:
            db.execute('PRAGMA foreign_keys=ON')
            yield db

    def create_search(self, parameters, scenes):
        search_id = str(uuid4())
        generation = parameters['catalog_generation']
        with self._connect() as db:
            db.execute('INSERT INTO snapshots VALUES (?, ?, ?, ?)',
                       (search_id, json.dumps(_safe(parameters)), len(scenes), time.time()))
            db.executemany(
                """INSERT INTO scene_versions VALUES (?, ?, ?)
                   ON CONFLICT(generation, scene_id) DO NOTHING""",
                ((generation, scene['id'], json.dumps(_safe(scene))) for scene in scenes),
            )
            db.executemany('INSERT INTO snapshot_scenes VALUES (?, ?, ?, ?)',
                           ((search_id, ordinal, generation, scene['id']) for ordinal, scene in enumerate(scenes)))
        return search_id

    def get_search(self, search_id, offset=0, limit=50):
        if offset < 0 or not 1 <= limit <= 50:
            raise ValueError('offset must be nonnegative and limit must be 1–50')
        with self._connect() as db:
            db.execute('BEGIN IMMEDIATE')
            header = db.execute('SELECT parameters,total FROM snapshots WHERE id=?', (search_id,)).fetchone()
            if header is not None:
                parameters, total = header
                scenes = []
                if offset < total:
                    scenes = [json.loads(payload) for payload, in db.execute(
                        """SELECT v.payload FROM snapshot_scenes s JOIN scene_versions v
                           ON (s.generation,s.scene_id)=(v.generation,v.scene_id)
                           WHERE s.snapshot_id=? AND s.ordinal>=? ORDER BY s.ordinal LIMIT ?""",
                        (search_id, offset, limit))]
                db.execute('UPDATE snapshots SET activity=? WHERE id=?', (time.time(), search_id))
                return dict(search_id=search_id, total=total, offset=offset, limit=limit,
                            parameters=json.loads(parameters), scenes=scenes)
        return self.legacy.get_search(search_id, offset, limit)

    def get_search_scene(self, search_id, index):
        if not 0 <= index <= 2**31 - 1:
            return None
        with self._connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute(
                """SELECT v.payload FROM snapshot_scenes s JOIN scene_versions v
                   ON (s.generation,s.scene_id)=(v.generation,v.scene_id)
                   WHERE s.snapshot_id=? AND s.ordinal=?""", (search_id, index),
            ).fetchone()
            if row is not None:
                db.execute('UPDATE snapshots SET activity=? WHERE id=?', (time.time(), search_id))
                return json.loads(row[0])
        return self.legacy.get_search_scene(search_id, index)

    def cleanup_expired_jobs(self, now=None):
        cutoff = _timestamp(now) - TTL_SECONDS
        with self._connect() as db:
            removed = db.execute('DELETE FROM snapshots WHERE activity < ?', (cutoff,)).rowcount
            if removed:
                db.execute("""DELETE FROM scene_versions WHERE NOT EXISTS (
                               SELECT 1 FROM snapshot_scenes s
                               WHERE (s.generation,s.scene_id)=(scene_versions.generation,scene_versions.scene_id)
                             )""")
        self.legacy.cleanup_expired_jobs(now)
        return removed
