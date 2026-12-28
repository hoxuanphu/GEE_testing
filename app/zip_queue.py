"""Process-local admission for CDSE product archives."""
import asyncio
from collections import OrderedDict
from threading import Lock

_sizes = OrderedDict()
_lock = Lock()


def remember_size(product_id, size):
    if isinstance(size, int) and size > 0:
        with _lock:
            _sizes[product_id] = size
            _sizes.move_to_end(product_id)
            if len(_sizes) > 20000:
                _sizes.popitem(last=False)


def concurrency(size):
    if not size or size >= 2_000_000_000:
        return 1
    if size < 500_000_000:
        return 5
    return 3 if size < 1_000_000_000 else 2


class ZipQueue:
    def __init__(self):
        self.limit = 0
        self.running = set()
        self.waiting = []
        self.changed = asyncio.Event()

    def configure(self, limit):
        self.limit = limit
        self.notify()

    def notify(self):
        self.changed.set()
        self.changed = asyncio.Event()

    def ticket(self, source, product_id):
        with _lock:
            size = _sizes.get(product_id)
        return ZipTicket(self, source, concurrency(size))


class ZipTicket:
    def __init__(self, queue, source, count):
        self.queue = queue
        self.source = source
        # Thirty units represent one source, divisible by 1, 2, 3 and 5.
        self.cost = 30 // count

    def locked(self):
        q = self.queue
        if q.limit and len(q.running) >= q.limit:
            return True
        for other in q.waiting:
            if other is self:
                break
            if other.source == self.source:
                return True
        used = sum(t.cost for t in q.running if t.source == self.source)
        return used + self.cost > 30

    async def acquire(self):
        q = self.queue
        q.waiting.append(self)
        try:
            while self.locked():
                await q.changed.wait()
            q.running.add(self)
            return True
        finally:
            q.waiting.remove(self)
            q.notify()

    def release(self):
        self.queue.running.remove(self)
        self.queue.notify()
