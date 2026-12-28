"""Unified progress and controls for the application's downloads."""
import asyncio
from email.message import Message
from functools import partial
import logging
import os
import re
from threading import Lock
from time import time
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from fastapi import HTTPException, Query
from fastapi.responses import JSONResponse
from anyio import CancelScope, from_thread, to_thread

from .export_resources import CURRENT_SCENE, RESOURCES, SceneExport, TransferCancelled
from .scene_delivery import remove_delivery
from .zip_queue import ZipQueue
from .task_history import ACTIVE, TaskHistory
from .timeseries import BusyError
from .umbra_transfer import download_attempt


SCENE_PATH = re.compile(r'/api/scene-catalog/[^/]+/download/[^/]+')
UMBRA_PATH = re.compile(r'/api/(?:umbra|iceye)/search/[^/]+/scenes/[^/]+/download')
logger = logging.getLogger(__name__)


def _sar_whole_scene(path, query):
    return path == '/api/s1gee/download' and parse_qs(query).get(b'extent', [])[-1:] == [b'scene']

DOWNLOAD_PATH = re.compile(
    r'/api/(?:download/[^/]+|(?:dem|s1gee|s1|s2|s1/s3|s2/s3|s2/aws)/download'
    r'|s1/crop(?:-mosaic)?|s2/aws/province-mosaic'
    r'|scene-catalog/[^/]+/download/[^/]+|scene-inventory/[^/]+/csv'
    r'|s5p/search/[^/]+/scenes/[^/]+/download'
    r'|(?:umbra|iceye)/search/[^/]+/scenes/[^/]+/download'
    r'|(?:timeseries|esri|matched-frame)/jobs/[^/]+/download'
    r'|matched-frame/jobs/[^/]+/files/[^/]+|download-jobs/[^/]+/file'
    r'|timeseries/batches/[^/]+/years/[^/]+/(?:download|csv))'
)


class DownloadTransfers:
    def __init__(self):
        self.zip_queue = ZipQueue()
        self.items = {}
        self.stops = {}
        self.cancelled_umbra = {}
        self.lock = Lock()

    def snapshot(self):
        with self.lock:
            return [item.copy() for item in self.items.values()]

    def status(self, job_id):
        with self.lock:
            item = self.items.get(job_id)
            return item['status'] if item is not None else None

    def start(self, path, query):
        job_id = uuid4().hex
        stopped = asyncio.Event()
        loop = asyncio.get_running_loop()
        params = parse_qs(query.decode('utf-8', errors='replace'))
        name = next((params[key][0] for key in ('filename', 'scene_ids', 'product_id', 'product_ids')
                     if params.get(key)), None)
        token = download_attempt(query) if UMBRA_PATH.fullmatch(path) else None
        attempt = (path, token) if token is not None else None
        with self.lock:
            if attempt is not None and self.cancelled_umbra.get(attempt, 0) > time():
                raise TransferCancelled
            self.stops[job_id] = (loop, stopped, attempt)
            self.items[job_id] = {
                'id': job_id, 'kind': 'transfer', 'status': 'queued',
                'stage': 'queued', 'created': time(), 'source': path,
                'filename': name[:240] if name else None,
                'bytes_sent': 0, 'bytes_total': None, 'bytes_estimated': False,
            }
        return job_id, stopped

    def cancel(self, job_id):
        with self.lock:
            item = self.items.get(job_id)
            if item is None:
                raise HTTPException(404, 'Không tìm thấy tác vụ.')
            if item['status'] not in {'queued', 'running', 'cancelling'}:
                raise HTTPException(409, 'Lượt tải đã kết thúc.')
            loop, stopped, attempt = self.stops[job_id]
            if attempt is not None:
                # Chrome retries an interrupted attachment with the same URL.
                now = time()
                self.cancelled_umbra = {key: expiry for key, expiry in self.cancelled_umbra.items()
                                        if expiry > now}
                if len(self.cancelled_umbra) >= 1024:
                    self.cancelled_umbra.pop(next(iter(self.cancelled_umbra)))
                self.cancelled_umbra[attempt] = now + 3600
            item['status'] = 'cancelling'
            loop.call_soon_threadsafe(stopped.set)
            return item.copy()

    def check_cancelled(self, job_id):
        with self.lock:
            if self.items[job_id]['status'] == 'cancelling':
                raise TransferCancelled

    def begin(self, job_id):
        with self.lock:
            item = self.items[job_id]
            if item['status'] == 'cancelling':
                raise TransferCancelled
            item.update(status='running', stage='preparing')

    def update(self, job_id, **fields):
        with self.lock:
            self.items[job_id].update(fields)

    def finish(self, job_id, status):
        with self.lock:
            item = self.items[job_id]
            self.stops.pop(job_id, None)
            if item['status'] == 'cancelling' and status != 'completed':
                status = 'cancelled'
                item.pop('error', None)
            item['status'] = status
            if status == 'completed':
                item['stage'] = 'completed'
            completed = [key for key, item in self.items.items() if item['status'] not in ACTIVE]
            for key in completed[:-200]:
                self.items.pop(key)

    def hide(self, job_id):
        with self.lock:
            self.items.pop(job_id, None)
            self.stops.pop(job_id, None)


class DownloadTransferMiddleware:
    def __init__(self, app, transfers):
        self.app = app
        self.transfers = transfers
        self.slot = asyncio.Lock()
        self.umbra_slots = asyncio.Semaphore(4)
        self.assembly_slot = asyncio.Lock()

    @staticmethod
    def tracked(path, query):
        if UMBRA_PATH.fullmatch(path):
            try:
                return download_attempt(query) is not None
            except ValueError:
                return False
        return bool(DOWNLOAD_PATH.fullmatch(path)) or (
            path == '/api/s2/bands' and parse_qs(query).get(b'action') == [b'download']
        )

    @staticmethod
    async def acquire_slot(slot, receive, stopped):
        # A waiting request can be abandoned without starting an export.
        if not slot.locked():
            await slot.acquire()
            return True

        async def wait_for_disconnect():
            while (await receive())['type'] != 'http.disconnect':
                pass

        ticket = asyncio.create_task(slot.acquire())
        disconnected = asyncio.create_task(wait_for_disconnect())
        cancelled = asyncio.create_task(stopped.wait())
        admitted = False
        try:
            done, _ = await asyncio.wait((ticket, disconnected, cancelled), return_when=asyncio.FIRST_COMPLETED)
            disconnected.cancel()
            cancelled.cancel()
            await asyncio.gather(disconnected, cancelled, return_exceptions=True)
            admitted = done == {ticket}
            return admitted
        finally:
            disconnected.cancel()
            cancelled.cancel()
            if not admitted:
                if ticket.done() and not ticket.cancelled() and ticket.result():
                    slot.release()
                else:
                    ticket.cancel()

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['method'] != 'GET':
            return await self.app(scope, receive, send)
        path = scope['path']
        query = scope.get('query_string', b'')
        if not self.tracked(path, query):
            return await self.app(scope, receive, send)

        try:
            job, stopped = self.transfers.start(path, query)
        except TransferCancelled:
            return await JSONResponse({'detail': 'Lượt tải Umbra đã được hủy.'}, status_code=409)(scope, receive, send)
        navigation = dict(scope.get('headers', ())).get(b'sec-fetch-mode') == b'navigate'
        acquired = False
        assembling = False
        scene = None
        # FileResponse must emit chunks for the byte count to be observable.
        scope = {**scope, 'extensions': {key: value for key, value in
                 scope.get('extensions', {}).items() if key != 'http.response.pathsend'}}
        sent = 0
        total = None
        estimated = False
        outcome = 'interrupted'
        accepted = False
        redirect = False
        response_started = False
        destination = None
        disconnected = False

        async def acquire_assembly():
            nonlocal acquired, assembling
            assembling = await self.acquire_slot(self.assembly_slot, receive, stopped)
            if not assembling:
                raise TransferCancelled
            self.transfers.check_cancelled(job)
            self.transfers.update(job, stage='assembling')
            # Keep the fetch slot until the local writer has room for this scene.
            self.slot.release()
            acquired = False

        async def watch_receive():
            nonlocal disconnected
            message = await receive()
            if message['type'] == 'http.disconnect':
                disconnected = True
            return message

        async def watch_send(message):
            nonlocal sent, total, estimated, outcome, redirect, accepted, destination, disconnected, response_started
            self.transfers.check_cancelled(job)
            if destination is not None:
                return
            if message['type'] == 'http.response.start':
                code = message['status']
                headers = dict(message.get('headers', ()))
                redirect = 300 <= code < 400
                if navigation and code in (303, 307, 308):
                    target = urlsplit(headers.get(b'location', b'').decode('ascii', errors='replace'))
                    if (target.path.startswith('/') and not target.netloc and not target.scheme
                            and target.path.isascii() and target.query.isascii()
                            and self.tracked(target.path, target.query.encode('utf-8'))):
                        destination = target
                        return
                accepted = 200 <= code < 300
                if accepted:
                    length = headers.get(b'content-length', b'')
                    estimate = headers.get(b'x-s3-total-bytes', b'')
                    estimated = not length.isdigit() and estimate.isdigit() and int(estimate) > 0
                    if estimated:
                        length = estimate
                    total = int(length) if length.isdigit() else None
                    metadata = Message()
                    metadata['Content-Disposition'] = headers.get(b'content-disposition', b'').decode('latin-1')
                    fields = {'stage': 'transferring', 'bytes_total': total, 'bytes_estimated': estimated}
                    if filename := metadata.get_filename():
                        fields['filename'] = filename
                    self.transfers.update(job, **fields)
                elif not redirect:
                    outcome = 'failed'
                    self.transfers.update(job, error=f'HTTP {code}')
            try:
                await send(message)
                if message['type'] == 'http.response.start':
                    response_started = True
            except OSError:
                disconnected = True
                raise
            if message['type'] == 'http.response.body' and accepted and not disconnected:
                sent += len(message.get('body', b''))
                self.transfers.update(job, bytes_sent=sent)
                if not message.get('more_body', False) and (estimated or total is None or sent == total):
                    outcome = 'completed'

        try:
            slot = self.umbra_slots if UMBRA_PATH.fullmatch(path) else self.slot
            if re.fullmatch(r'/api/s[12]/(?:s3/)?download', path):
                product = parse_qs(query.decode('utf8', errors='replace')).get('product_id', [''])[-1]
                source = 'S3' if '/s3/' in path else 'OData'
                slot = self.transfers.zip_queue.ticket(source, product)
                self.transfers.update(job, zip_source=source)
            acquired = await self.acquire_slot(slot, receive, stopped)
            if slot is self.umbra_slots:
                scope['umbra_cancel_check'] = partial(self.transfers.check_cancelled, job)
            self.transfers.check_cancelled(job)
            if not acquired:
                return
            self.transfers.begin(job)
            next_scope = scope
            for _ in range(4):
                destination = None
                current_scene = None
                current_path = next_scope['path']
                if SCENE_PATH.fullmatch(current_path) or _sar_whole_scene(current_path, next_scope.get('query_string', b'')):
                    scene = current_scene = SceneExport(
                        job, partial(self.transfers.check_cancelled, job),
                        partial(self.transfers.update, job), partial(from_thread.run, acquire_assembly),
                    )
                token = CURRENT_SCENE.set(current_scene)
                try:
                    await self.app(next_scope.copy(), watch_receive, watch_send)
                finally:
                    CURRENT_SCENE.reset(token)
                if destination is None:
                    break
                next_scope = {
                    **scope, 'path': destination.path, 'raw_path': destination.path.encode('ascii'),
                    'query_string': destination.query.encode('ascii'),
                }
            else:
                redirect = False
                outcome = 'failed'
                self.transfers.update(job, error='Không mở được đường dẫn tải tệp.')
                await send({'type': 'http.response.start', 'status': 508, 'headers': []})
                await send({'type': 'http.response.body', 'body': b''})
        except TransferCancelled:
            redirect = False
            outcome = 'cancelled'
            if not response_started:
                await JSONResponse({'detail': 'Lượt tải đã được hủy.'}, status_code=409)(scope, receive, send)
            # An incomplete HTTP response makes the server close the connection.
            # Sending a final chunk could let the browser save a truncated file as complete.
        except Exception:
            if not disconnected:
                outcome = 'failed'
                self.transfers.update(job, error='Không gửi được tệp.')
            raise
        finally:
            try:
                if scene is not None:
                    with CancelScope(shield=True):
                        if scene.delivery_directory is not None:
                            await to_thread.run_sync(remove_delivery, scene.delivery_directory)
                        elif scene.result is not None and (scene.temporary_result or outcome != 'completed'):
                            await to_thread.run_sync(partial(scene.result.unlink, missing_ok=True))
            except OSError:
                logger.warning('Could not remove scene export for transfer %s', job)
            finally:
                if scene is not None and scene.reserved:
                    RESOURCES.release_scene_disk(job)
                if redirect:
                    self.transfers.hide(job)
                else:
                    self.transfers.finish(job, outcome)
                if assembling:
                    self.assembly_slot.release()
                if acquired:
                    slot.release()


def register_task_center(api, series_store, batch_store, frame_store,
                         esri_provider, download_store_provider, batch_provider,
                         download_service_provider):
    transfers = DownloadTransfers()
    api.add_middleware(DownloadTransferMiddleware, transfers=transfers)

    history = TaskHistory(transfers, series_store, batch_store, frame_store,
                          esri_provider, download_store_provider)

    @api.put('/api/tasks/zip-limit')
    async def set_zip_limit(limit: int = Query(..., ge=0)):
        transfers.zip_queue.configure(limit)
        return {'zip_limit': limit}

    @api.get('/api/tasks')
    def list_tasks(offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100),
                   status: str = Query('all', pattern='^(all|active|finished)$')):
        return {**history.page(offset, limit, status), 'zip_limit': transfers.zip_queue.limit}

    @api.post('/api/tasks/{kind}/{job_id}/cancel')
    def cancel_task(kind: str, job_id: str):
        if kind == 'transfer':
            return transfers.cancel(job_id)
        status = history.status(kind, job_id)
        if status is None:
            raise HTTPException(404, 'Không tìm thấy tác vụ.')
        if kind == 'timeseries':
            return series_store.cancel_job(job_id)
        if kind == 'annual':
            return batch_provider().pause(job_id)
        if kind == 'frame':
            return frame_store.cancel_job(job_id)
        if kind == 'esri':
            return esri_provider().cancel(job_id)
        if kind == 'sentinel2':
            return download_service_provider().cancel(job_id)
        raise HTTPException(409, 'Tác vụ này chưa hỗ trợ hủy.')

    @api.get('/api/tasks/{kind}/{job_id}/files')
    def task_file_size(kind: str, job_id: str):
        status = history.status(kind, job_id)
        if status is None:
            raise HTTPException(404, 'Không tìm thấy tác vụ.')
        if kind == 'timeseries':
            directory = series_store._job_dir(job_id)
        elif kind == 'annual':
            directory = batch_store.directory(job_id)
        else:
            raise HTTPException(409, 'Loại tác vụ này chưa hỗ trợ xóa tệp kết quả.')
        if directory.is_symlink():
            raise HTTPException(409, 'Thư mục tác vụ không hợp lệ.')
        count = size = 0
        for root, _, names in os.walk(directory, followlinks=False):
            for name in names:
                path = os.path.join(root, name)
                if os.path.islink(path):
                    continue
                try:
                    size += os.path.getsize(path)
                    count += 1
                except FileNotFoundError:
                    continue
        return {'bytes': size, 'files': count}

    @api.delete('/api/tasks/{kind}/{job_id}')
    def hide_task(kind: str, job_id: str, delete_files: bool = False):
        status = history.status(kind, job_id)
        if status is None:
            raise HTTPException(404, 'Không tìm thấy tác vụ.')
        if status in ACTIVE:
            raise HTTPException(409, 'Hãy dừng tác vụ trước khi xóa khỏi danh sách.')
        if delete_files and kind not in ('timeseries', 'annual'):
            raise HTTPException(409, 'Loại tác vụ này chưa hỗ trợ xóa tệp kết quả.')
        if kind == 'transfer':
            transfers.hide(job_id)
        elif kind == 'timeseries':
            try:
                series_store.hide_job(job_id, delete_files=delete_files)
            except BusyError as exc:
                raise HTTPException(409, str(exc)) from None
        elif kind == 'annual':
            try:
                batch_store.hide_batch(job_id, delete_files=delete_files)
            except BusyError as exc:
                raise HTTPException(409, str(exc)) from None
        else:
            with series_store._connect() as db:
                db.execute('INSERT OR IGNORE INTO hidden_tasks VALUES (?,?)', (kind, job_id))
        return {'hidden': True}
