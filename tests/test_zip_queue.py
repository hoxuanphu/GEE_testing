import asyncio
import unittest

from app.cdse import _normalize_product
from app.zip_queue import ZipQueue, concurrency


class ZipTests(unittest.IsolatedAsyncioTestCase):
    async def test_thresholds_and_source_isolation(self):
        for size, count in [(0, 1), (499999999, 5), (500000000, 3),
                            (999999999, 3), (1000000000, 2),
                            (1999999999, 2), (2000000000, 1)]:
            self.assertEqual(concurrency(size), count)
            key = 'test-' + str(size)
            _normalize_product({'Id': key, 'Name': 'test', 'ContentLength': size}, False)
            q = ZipQueue()
            for _ in range(count):
                ticket = q.ticket('S3', key)
                self.assertFalse(ticket.locked())
                await ticket.acquire()
            self.assertTrue(q.ticket('S3', key).locked())
            self.assertFalse(q.ticket('OData', key).locked())

    async def test_resize_and_cancel(self):
        q = ZipQueue()
        q.configure(1)
        first = q.ticket('S3', 'unknown')
        await first.acquire()
        second = q.ticket('OData', 'unknown')
        waiting = asyncio.create_task(second.acquire())
        await asyncio.sleep(0)
        self.assertFalse(waiting.done())
        q.configure(2)
        await asyncio.wait_for(waiting, 1)
        q.configure(1)
        self.assertEqual(len(q.running), 2)
        first.release()
        third = q.ticket('S3', 'unknown')
        waiting = asyncio.create_task(third.acquire())
        await asyncio.sleep(0)
        waiting.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await waiting
        self.assertFalse(q.waiting)
        second.release()
        self.assertFalse(third.locked())

    async def test_mixed_sizes_and_fifo(self):
        q = ZipQueue()
        for key, size in [('small', 100), ('medium', 1000000000)]:
            _normalize_product({'Id': key, 'Name': 'test', 'ContentLength': size}, False)
            await q.ticket('S3', key).acquire()
        self.assertTrue(q.ticket('S3', 'medium').locked())
        self.assertFalse(q.ticket('S3', 'small').locked())
        big = asyncio.create_task(q.ticket('S3', 'unknown').acquire())
        await asyncio.sleep(0)
        self.assertTrue(q.ticket('S3', 'small').locked())
        for ticket in list(q.running):
            ticket.release()
        await asyncio.wait_for(big, 1)
