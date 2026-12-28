import asyncio
import tempfile
import unittest
from pathlib import Path
from threading import Event
from uuid import uuid4

from app.export_resources import CURRENT_SCENE
from app.scene_delivery import cleanup_deliveries, run_scene_writer, scene_delivery
from app.task_center import DownloadTransferMiddleware, DownloadTransfers


class SceneDeliveryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.scope = {'type': 'http', 'method': 'GET', 'path': '/api/scene-catalog/sample/download/0',
                      'headers': []}

    async def receive(self):
        raise AssertionError('Unexpected receive')

    async def test_asgi_cancellation_waits_for_writer_before_removal(self):
        for tracked in (False, True):
            with self.subTest(tracked=tracked):
                started = asyncio.Event()
                loop = asyncio.get_running_loop()
                release = Event()
                written = []

                def write():
                    with scene_delivery(self.root, 'test.tif', CURRENT_SCENE.get()) as (out, response):
                        out.write_bytes(b'part')
                        written.append(out)
                        loop.call_soon_threadsafe(started.set)
                        if not release.wait(5):
                            raise RuntimeError('Test did not release writer')
                        out.write_bytes(b'complete')
                    return response

                async def app(scope, receive, send):
                    response = await run_scene_writer(write)
                    await response(scope, receive, send)

                async def send(_):
                    self.fail('Canceled request must not call send')

                api = DownloadTransferMiddleware(app, DownloadTransfers()) if tracked else app
                task = asyncio.create_task(api(self.scope, self.receive, send))
                try:
                    await asyncio.wait_for(started.wait(), 3)
                    task.cancel()
                    await asyncio.sleep(0)
                    self.assertFalse(task.done())
                    self.assertTrue(written[0].is_file())
                finally:
                    release.set()
                    with self.assertRaises(asyncio.CancelledError):
                        await task
                self.assertFalse(written[0].parent.exists())

    async def test_send_failure_removes_file_and_directory(self):
        paths = []

        async def app(scope, receive, send):
            with scene_delivery(self.root, 'test.tif', CURRENT_SCENE.get()) as (out, response):
                out.write_bytes(b'fixture')
                paths.append(out)
            await response(scope, receive, send)

        async def send(message):
            if message['type'] == 'http.response.body':
                raise OSError('Peer disconnected')

        middleware = DownloadTransferMiddleware(app, DownloadTransfers())
        with self.assertRaises(OSError):
            await middleware(self.scope, self.receive, send)
        self.assertFalse(paths[0].parent.exists())

    def test_startup_cleanup_only_removes_managed_directories(self):
        root = self.root / '.scene-delivery'
        managed = root / uuid4().hex
        managed.mkdir(parents=True)
        (managed / '.gee-scene-delivery').touch()
        (managed / 'scene.tif').write_bytes(b'partial')
        unrelated = root / uuid4().hex
        unrelated.mkdir()
        previous = self.root / (uuid4().hex + '.tif')
        previous.write_bytes(b'previous')
        cleanup_deliveries(self.root)
        self.assertFalse(managed.exists())
        self.assertTrue(unrelated.is_dir())
        self.assertEqual(previous.read_bytes(), b'previous')
