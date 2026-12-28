"""Request-owned files for direct GEE catalogue downloads."""
import asyncio
from contextlib import contextmanager, suppress
import logging
from uuid import UUID, uuid4

from anyio import CancelScope, to_thread
from fastapi.responses import FileResponse

from .task_files import remove_task_directory


logger = logging.getLogger(__name__)
_OWNER = '.gee-scene-delivery'


def _root(downloads):
    return downloads / '.scene-delivery'


def remove_delivery(directory):
    root = directory.parent
    if root.is_symlink() or root.is_junction() or directory.is_symlink() or directory.is_junction():
        logger.warning('Skipped redirected scene delivery directory')
        return
    try:
        remove_task_directory(directory, root)
    except (OSError, RuntimeError, ValueError):
        logger.warning('Could not remove scene delivery %s', directory.name)


def cleanup_deliveries(downloads):
    root = _root(downloads)
    if not root.is_dir() or root.is_symlink() or root.is_junction():
        return
    for directory in root.iterdir():
        try:
            owned = UUID(directory.name).hex == directory.name
        except ValueError:
            continue
        if owned and (directory / _OWNER).is_file():
            remove_delivery(directory)


class _DeliveryResponse(FileResponse):
    async def cleanup(self):
        with CancelScope(shield=True):
            await to_thread.run_sync(remove_delivery, self.path.parent)

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            await self.cleanup()


async def run_scene_writer(operation, *args):
    # A native ASGI cancellation can unwind a threadpool await before the writer
    # closes its handles. Keep the request and disk reservation alive until then.
    writer = asyncio.create_task(to_thread.run_sync(operation, *args))
    try:
        return await asyncio.shield(writer)
    except asyncio.CancelledError:
        with CancelScope(shield=True):
            while not writer.done():
                with suppress(asyncio.CancelledError):
                    await asyncio.wait((writer,))
            if not writer.cancelled():
                with suppress(Exception):
                    response = writer.result()
                    if isinstance(response, _DeliveryResponse):
                        await response.cleanup()
        raise


@contextmanager
def scene_delivery(downloads, filename, transfer):
    if transfer is not None:
        transfer.check()
    root = _root(downloads)
    root.mkdir(parents=True, exist_ok=True)
    if root.is_symlink() or root.is_junction():
        raise OSError('Redirected scene delivery directory')
    directory = root / uuid4().hex
    directory.mkdir()
    path = directory / 'scene.tif'
    if transfer is not None:
        transfer.delivery_directory = directory
    try:
        (directory / _OWNER).touch()
        if transfer is not None:
            transfer.result = path
            transfer.temporary_result = True
            transfer.update(filename=filename)
        response_type = _DeliveryResponse if transfer is None else FileResponse
        yield path, response_type(path, media_type='image/tiff', filename=filename)
    except BaseException:
        if transfer is None:
            remove_delivery(directory)
        raise
