"""Select a task page before loading job details or checking result files."""
from collections import defaultdict
from contextlib import ExitStack
from dataclasses import dataclass
import json


ACTIVE = {'queued', 'running', 'cancelling', 'pausing'}
_ACTIVE_SQL = "('queued','running','cancelling','pausing')"
_ORDER = {kind: index for index, kind in enumerate(
    ('transfer', 'timeseries', 'annual', 'frame', 'esri', 'sentinel2'))}
_TABLES = {
    'timeseries': ('jobs t JOIN searches s ON s.id=t.search_id', 't.status', 't.created'),
    'annual': ('ts_batches t', 't.status', 't.created'),
    'frame': ('jobs t', 't.status', 't.created'),
    'sentinel2': ('download_jobs t', 't.state', 't.created_at'),
}


@dataclass(frozen=True)
class _TaskRef:
    kind: str
    id: str
    status: str
    created: float

    def order(self):
        if self.kind == 'transfer' and self.status == 'queued':
            return 1, self.created, _ORDER[self.kind]
        group = 0 if self.status in ACTIVE else 2
        return group, -(self.created or 0), _ORDER[self.kind]


def _parameters(values):
    return {name: values.get(name) for name in ('dataset', 'selection_mode', 'start_date', 'end_date')}


def _availability(status, path, url):
    return url if status in ('completed', 'partial') and path.is_file() else None


def _exclude_hidden(db, kind, shared):
    if db is shared:
        return 'NOT EXISTS (SELECT 1 FROM hidden_tasks h WHERE h.kind=? AND h.id=t.id)', (kind,)
    db.execute('CREATE TEMP TABLE task_center_hidden (id TEXT PRIMARY KEY)')
    db.executemany('INSERT INTO task_center_hidden VALUES (?)',
                   shared.execute('SELECT id FROM hidden_tasks WHERE kind=?', (kind,)))
    return 'NOT EXISTS (SELECT 1 FROM task_center_hidden h WHERE h.id=t.id)', ()


class TaskHistory:
    def __init__(self, transfers, series, batch, frame, esri_provider, downloads_provider):
        self.transfers = transfers
        self.series, self.batch, self.frame = series, batch, frame
        self.esri_provider = esri_provider
        self.downloads_provider = downloads_provider

    def _connections(self, stack, downloads):
        series = stack.enter_context(self.series._connect())
        batch = series if self.batch.db_path == self.series.db_path else stack.enter_context(self.batch._connect())
        connections = {'timeseries': series, 'annual': batch,
                       'frame': stack.enter_context(self.frame.connect())}
        if downloads is not None:
            connections['sentinel2'] = stack.enter_context(downloads.connect())
        for db in set(connections.values()):
            db.execute('BEGIN')
        return series, connections

    def page(self, offset, limit, status_filter):
        esri = self.esri_provider()
        with esri._lock:
            esri_jobs = {key: {**job, 'progress': (job.get('progress') or {}).copy()}
                         for key, job in esri._jobs.items()}
        transfers = {item['id']: item for item in self.transfers.snapshot()}
        downloads = self.downloads_provider()
        with ExitStack() as stack:
            shared, connections = self._connections(stack, downloads)
            hidden = {(kind, job_id) for kind, job_id in shared.execute(
                "SELECT kind,id FROM hidden_tasks WHERE kind IN ('transfer','esri')")}
            refs = [_TaskRef(kind, key, job['status'], job.get('created', 0))
                    for kind, jobs in [('transfer', transfers), ('esri', esri_jobs)]
                    for key, job in jobs.items() if (kind, key) not in hidden]
            active = sum(ref.status in ACTIVE for ref in refs)
            total = len(refs)
            sources = []
            for kind, db in connections.items():
                table, state, created = _TABLES[kind]
                visible, args = _exclude_hidden(db, kind, shared)
                count, running = db.execute(
                    f'SELECT COUNT(*), SUM({state} IN {_ACTIVE_SQL}) FROM {table} WHERE {visible}', args,
                ).fetchone()
                total += count
                active += running or 0
                sources.append((kind, db, table, state, created, visible, args))
            counts = {'active': active, 'finished': total - active}
            filtered = total if status_filter == 'all' else counts[status_filter]
            items = []
            if offset < filtered:
                refs = self._select_page(refs, sources, offset, limit, status_filter)
                items = self._details(refs, connections, esri, esri_jobs, transfers, downloads)
        return {'items': items, 'total': filtered, 'offset': offset, 'limit': limit, 'counts': counts}

    @staticmethod
    def _select_page(refs, sources, offset, limit, status_filter):
        if status_filter != 'all':
            refs = [ref for ref in refs if (ref.status in ACTIVE) == (status_filter == 'active')]
        for kind, db, table, state, created, visible, args in sources:
            if status_filter != 'all':
                op = 'IN' if status_filter == 'active' else 'NOT IN'
                visible += f' AND {state} {op} {_ACTIVE_SQL}'
            rows = db.execute(
                f"""SELECT t.id, {state}, {created} FROM {table} WHERE {visible}
                    ORDER BY ({state} IN {_ACTIVE_SQL}) DESC, {created} DESC, t.rowid LIMIT ?""",
                (*args, min(offset + limit, (1 << 63) - 1)),
            )
            refs.extend(_TaskRef(kind, row[0], row[1], row[2]) for row in rows)
        return sorted(refs, key=_TaskRef.order)[offset:offset + limit]

    def _details(self, refs, connections, esri, esri_jobs, transfers, downloads):
        ids = defaultdict(list)
        for ref in refs:
            ids[ref.kind].append(ref.id)
        batches = self.batch.read_batches(connections['annual'], ids['annual'])
        details = {}
        for kind, columns in [('timeseries', 't.*,s.parameters'), ('frame', 't.id,t.data'),
                              ('sentinel2', 't.id,t.payload')]:
            if ids[kind]:
                slots = ','.join('?' for _ in ids[kind])
                table = _TABLES[kind][0]
                details[kind] = {row['id']: row for row in connections[kind].execute(
                    f'SELECT {columns} FROM {table} WHERE t.id IN ({slots})', ids[kind])}
        sentinel_jobs = {key: json.loads(row['payload']) for key, row in details.get('sentinel2', {}).items()}
        available = set()
        if sentinel_jobs:
            artifacts = {job['artifact_key'] for job in sentinel_jobs.values()
                         if job['state'] == 'completed' and job.get('artifact_key')}
            available = downloads.available_artifact_keys(connections['sentinel2'], artifacts)
        result = []
        for ref in refs:
            kind, key = ref.kind, ref.id
            base = {'kind': kind, 'id': key, 'status': ref.status, 'created': ref.created}
            if kind == 'transfer':
                result.append(transfers[key])
            elif kind == 'annual':
                result.append({**base, **self._annual(batches[key])})
            elif kind == 'esri':
                result.append({**base, **self._esri(esri, esri_jobs[key], key)})
            elif kind == 'timeseries':
                result.append({**base, **self._timeseries(details[kind][key], key)})
            elif kind == 'frame':
                result.append({**base, **self._frame(json.loads(details[kind][key]['data']), key)})
            elif kind == 'sentinel2':
                job = sentinel_jobs[key]
                result.append({**base, **self._sentinel2(job, key, job.get('artifact_key') in available)})
        return result

    @staticmethod
    def _annual(batch):
        years = batch['years']
        return {
            'parameters': _parameters(batch['parameters']), 'error': batch['error'], 'years': years,
            'stage': str(batch['current_year']) if batch['current_year'] else None,
            'total': sum(year['total'] for year in years) if all(year['total'] is not None for year in years) else None,
            **{field: sum(year[field] for year in years) for field in ('processed', 'succeeded', 'failed')},
        }

    @staticmethod
    def _esri(esri, job, key):
        progress = job['progress']
        return {
            'parameters': {'dataset': 'Esri World Imagery'}, 'error': job.get('error'),
            'total': progress.get('total'),
            **{field: progress.get(field, 0) for field in ('processed', 'succeeded', 'failed')},
            'download_url': _availability(job['status'], esri.root / key / 'imagery.tif',
                                          f'/api/esri/jobs/{key}/download'),
        }

    def _timeseries(self, row, key):
        return {
            **{field: row[field] for field in ('stage', 'total', 'processed', 'succeeded', 'failed', 'error')},
            'parameters': _parameters(json.loads(row['parameters'])),
            'download_url': _availability(row['status'], self.series._job_dir(key) / 'timeseries.zip',
                                          f'/api/timeseries/jobs/{key}/download'),
        }

    def _frame(self, job, key):
        return {
            **{field: job.get(field) for field in ('stage', 'total', 'processed', 'succeeded', 'failed', 'error')},
            'download_url': _availability(job['status'], self.frame.job_dir(key) / 'result.zip',
                                          f'/api/matched-frame/jobs/{key}/download') if job['succeeded'] else None,
        }

    @staticmethod
    def _sentinel2(job, key, available):
        completed = job['state'] == 'completed'
        return {
            'status': 'expired' if completed and not available else job['state'],
            'parameters': {'dataset': 'sentinel2'}, 'stage': job.get('stage'),
            'total': job.get('tiles_total'), 'processed': job.get('tiles_verified', 0),
            'succeeded': job.get('tiles_verified', 0), 'failed': 0, 'error': job.get('error_code'),
            'download_url': f'/api/download-jobs/{key}/file' if available else None,
        }

    def status(self, kind, job_id):
        with self.series._connect() as shared:
            if shared.execute('SELECT 1 FROM hidden_tasks WHERE kind=? AND id=?', (kind, job_id)).fetchone():
                return None
        if kind == 'transfer':
            return self.transfers.status(job_id)
        if kind == 'esri':
            esri = self.esri_provider()
            with esri._lock:
                job = esri._jobs.get(job_id)
                return job['status'] if job is not None else None
        if kind not in _TABLES:
            return None
        table, column, _ = _TABLES[kind]
        if kind == 'sentinel2':
            downloads = self.downloads_provider()
            if downloads is None:
                return None
            connect = downloads.connect
        elif kind == 'frame':
            connect = self.frame.connect
        else:
            connect = self.series._connect if kind == 'timeseries' else self.batch._connect
        with connect() as db:
            row = db.execute(f'SELECT {column} FROM {table} WHERE t.id=?', (job_id,)).fetchone()
        return row[0] if row is not None else None
